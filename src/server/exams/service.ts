import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
import type { CopyExamInput, MoveDirection, SaveExamInput, SaveQuestionInput } from "./schemas";

/*
 * Права, неизменяемость теста после первой попытки и заморозку вопросов опубликованного теста проверяет БД
 * (триггер exam_author_check: SU_NOT_COURSE_TEACHER, SU_FORBIDDEN). Сервис отвечает за порядок записей и атомарность.
 */

/** Ключ advisory-блокировки теста: тот же, что берёт триггер (и sp_start_exam), поэтому авторство и старт попытки не гоняются. */
const EXAM_LOCK_CLASS = 7001;

/** Блокирует тест до конца транзакции: правки вопросов одного теста идут по очереди. */
async function lockExam(tx: Prisma.TransactionClient, examId: number): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EXAM_LOCK_CLASS}::int, ${examId}::int)`;
}

/** Выставляет вопросам теста позиции 1..N в порядке (position, id); пишет только изменившиеся. */
async function renumber(tx: Prisma.TransactionClient, examId: number, order?: number[]): Promise<void> {
  const questions = await tx.question.findMany({ where: { examId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, position: true } });
  const ids = order ?? questions.map((q) => q.id);
  const current = new Map(questions.map((q) => [q.id, q.position]));
  for (const [i, id] of ids.entries()) {
    if (current.get(id) !== i + 1) await tx.question.update({ where: { id }, data: { position: i + 1 } });
  }
}

/**
 * Создаёт тест (автор — актор) или меняет существующий. Чужой курс → SU_NOT_COURSE_TEACHER из БД;
 * смена курса, вида, порога, длительности и уменьшение попыток после первой попытки → SU_FORBIDDEN.
 * Возвращает id теста.
 */
export async function saveExam(actor: Actor, input: SaveExamInput): Promise<number> {
  const data = {
    courseId: input.courseId,
    kind: input.kind,
    title: input.title,
    description: input.description ?? null,
    opensAt: input.opensAt ?? null,
    closesAt: input.closesAt ?? null,
    durationMin: input.durationMin,
    maxAttempts: input.maxAttempts ?? null,
    passPercent: input.passPercent,
  };
  return withActor(actor, async (tx) => {
    if (input.examId === undefined) {
      return (await tx.exam.create({ data: { ...data, createdBy: actor.userId }, select: { id: true } })).id;
    }
    return (await tx.exam.update({ where: { id: input.examId }, data, select: { id: true } })).id;
  });
}

/**
 * Создаёт или меняет вопрос и целиком перезаписывает его ответы в одной транзакции: либо всё новое,
 * либо всё прежнее. Новый вопрос встаёт в конец списка.
 */
export async function saveQuestion(actor: Actor, input: SaveQuestionInput): Promise<number> {
  return withActor(actor, async (tx) => {
    await lockExam(tx, input.examId);
    const base = { text: input.text, type: input.type, points: input.points };

    let questionId: number;
    if (input.questionId === undefined) {
      const last = await tx.question.aggregate({ where: { examId: input.examId }, _max: { position: true } });
      questionId = (await tx.question.create({ data: { examId: input.examId, ...base, position: (last._max.position ?? 0) + 1 }, select: { id: true } })).id;
    } else {
      const own = await tx.question.findFirst({ where: { id: input.questionId, examId: input.examId }, select: { id: true } });
      if (!own) throw new FieldRuleError("text", "Вопрос не найден: возможно, его уже удалили");
      await tx.question.update({ where: { id: own.id }, data: base });
      await tx.answer.deleteMany({ where: { questionId: own.id } });
      questionId = own.id;
    }
    await tx.answer.createMany({
      data: input.answers.map((a, i) => ({ questionId, text: a.text, isCorrect: a.isCorrect, position: i + 1 })),
    });
    return questionId;
  });
}

/** Удаляет вопрос (ответы уходят каскадом) и сдвигает позиции оставшихся, чтобы они шли подряд. */
export async function deleteQuestion(actor: Actor, questionId: number): Promise<void> {
  await withActor(actor, async (tx) => {
    const q = await tx.question.findUniqueOrThrow({ where: { id: questionId }, select: { examId: true } });
    await lockExam(tx, q.examId);
    await tx.question.delete({ where: { id: questionId } });
    await renumber(tx, q.examId);
  });
}

/** Меняет вопрос местами с соседним; на краю списка ничего не делает. */
export async function moveQuestion(actor: Actor, questionId: number, direction: MoveDirection): Promise<void> {
  await withActor(actor, async (tx) => {
    const q = await tx.question.findUniqueOrThrow({ where: { id: questionId }, select: { examId: true } });
    await lockExam(tx, q.examId);
    const order = (await tx.question.findMany({ where: { examId: q.examId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true } })).map((x) => x.id);
    const from = order.indexOf(questionId);
    const to = direction === "up" ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to], order[from]];
    await renumber(tx, q.examId, order);
  });
}

/** Удаляет тест с вопросами; после первой попытки БД не даст (SU_FORBIDDEN). */
export async function deleteExam(actor: Actor, examId: number): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.exam.delete({ where: { id: examId } });
  });
}

/**
 * Публикует тест; годность ключа (вопросы, верные ответы) проверяет БД. Уже опубликованный не трогаем.
 * Время публикации — часы БД (now()), с ними сравнивают видимость теста и sp_start_exam.
 */
export async function publishExam(actor: Actor, examId: number): Promise<void> {
  await withActor(actor, async (tx) => {
    await lockExam(tx, examId);
    const exam = await tx.exam.findUniqueOrThrow({ where: { id: examId }, select: { publishedAt: true } });
    if (exam.publishedAt) return;
    await tx.$executeRaw`UPDATE exams SET published_at = now() WHERE id = ${examId}::int`;
  });
}

/** Снимает публикацию. После первой попытки БД не даст (SU_FORBIDDEN, триггер exam_author_check). */
export async function unpublishExam(actor: Actor, examId: number): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.exam.update({ where: { id: examId }, data: { publishedAt: null } });
  });
}

/**
 * Копирует тест со всеми вопросами в другие курсы (sp_copy_exam, 0019): всё или ничего. Права на курсы,
 * публикацию копий и запрет копировать в тот же курс проверяет БД. Возвращает id копий.
 */
export async function copyExam(actor: Actor, input: CopyExamInput): Promise<number[]> {
  return withActor(actor, async (tx) => {
    const [row] = await tx.$queryRaw<{ ids: number[] }[]>`
      SELECT sp_copy_exam(${input.examId}::int, ${input.courseIds}::int[]) AS ids`;
    return row.ids;
  });
}
