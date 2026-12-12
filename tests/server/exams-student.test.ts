import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { saveAnswerSchema } from "@/server/exams/schemas";
import { publishExam, saveExam, saveQuestion } from "@/server/exams/service";
import { finishAttempt, getAttempt, getAttemptClock, listMyAttempts, listMyExams, saveAnswer, startExam } from "@/server/exams/student";
import { attemptClockAction, finishAttemptAction, saveAnswerAction, startExamAction } from "@/server/exams/student-actions";
import { ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

let w: World;
let teacher: Actor;
let student: Actor;
let otherStudent: Actor;

const HOUR = 3_600_000;

type ExamOver = Partial<Parameters<typeof saveExam>[1]>;

/**
 * Опубликованный тест курса с двумя вопросами: single (верный — первый вариант, 1 балл) и multiple
 * (верные — первый и второй, 1 балл). Возвращает id теста и ключ.
 */
async function publishedExam(over: ExamOver = {}) {
  const examId = await saveExam(teacher, { courseId: w.course.id, kind: "test", title: "Тест студента", durationMin: 30, passPercent: 50, ...over });
  const single = await saveQuestion(teacher, {
    examId,
    text: "Один ответ",
    type: "single",
    points: 1,
    answers: [{ text: "Да", isCorrect: true }, { text: "Нет", isCorrect: false }],
  });
  const multiple = await saveQuestion(teacher, {
    examId,
    text: "Несколько ответов",
    type: "multiple",
    points: 1,
    answers: [{ text: "А", isCorrect: true }, { text: "Б", isCorrect: true }, { text: "В", isCorrect: false }],
  });
  await publishExam(teacher, examId);
  const answers = await prisma.answer.findMany({ where: { questionId: { in: [single, multiple] } }, orderBy: [{ questionId: "asc" }, { position: "asc" }] });
  const of = (q: number) => answers.filter((a) => a.questionId === q).map((a) => a.id);
  return { examId, single: { id: single, answers: of(single) }, multiple: { id: multiple, answers: of(multiple) } };
}

/** Строгий экзамен: окно вокруг текущего момента и лимит попыток. */
const strictExam = (maxAttempts: number) =>
  publishedExam({ kind: "exam", opensAt: new Date(Date.now() - HOUR), closesAt: new Date(Date.now() + 24 * HOUR), maxAttempts });

/** Переносит дедлайн попытки в прошлое (как в tests/db/exams.test.ts): время в БД не подделать. */
async function expire(resultId: number) {
  await ownerPool.query(
    `UPDATE exam_results SET started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute' WHERE id = $1`,
    [resultId],
  );
}

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
  student = { userId: w.students[0].userId, role: "student" };
  otherStudent = { userId: w.students[1].userId, role: "student" };
  session.userId = w.students[0].userId;
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const courses = [w.course.id];
    const users = [w.adminUserId, w.teacher.userId, w.otherTeacher.userId, ...w.students.map((s) => s.userId)];
    const exams = "SELECT id FROM exams WHERE course_id = ANY($1)";
    const results = `SELECT id FROM exam_results WHERE exam_id IN (${exams})`;
    const questions = `SELECT id FROM questions WHERE exam_id IN (${exams})`;
    await c.query(`DELETE FROM exam_result_answers WHERE result_id IN (${results})`, [courses]);
    await c.query(`DELETE FROM exam_results WHERE exam_id IN (${exams})`, [courses]);
    await c.query(`DELETE FROM answers WHERE question_id IN (${questions})`, [courses]);
    await c.query(`DELETE FROM questions WHERE exam_id IN (${exams})`, [courses]);
    await c.query(`DELETE FROM exams WHERE course_id = ANY($1)`, [courses]);
    await c.query(
      `DELETE FROM audit_logs WHERE actor_user_id = ANY($1)
          AND table_name IN ('exams', 'questions', 'answers', 'exam_results', 'exam_result_answers')`,
      [users],
    );
    await removeWorlds(c, [w]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

async function caught(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

const suCode = async (fn: () => Promise<unknown>) => parseDbError(await caught(fn))?.code;

const form = (fields: Record<string, string | number>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
  return fd;
};

describe("startExam", () => {
  it("start returns attempt with deadline", async () => {
    const { examId } = await publishedExam({ durationMin: 30 });
    const before = Date.now();
    const id = await startExam(student, examId);
    const attempt = await getAttempt(student.userId, id);
    expect(attempt).toMatchObject({ resultId: id, examId, status: "in_progress", attemptNo: 1, scorePercent: null, passed: null });
    const ms = attempt!.deadlineAt.getTime() - before;
    expect(ms).toBeGreaterThan(29 * 60_000);
    expect(ms).toBeLessThan(31 * 60_000);
    expect(attempt!.remainingMs).toBeGreaterThan(29 * 60_000);
    expect(attempt!.remainingMs).toBeLessThanOrEqual(30 * 60_000);
  });

  it("second start resumes", async () => {
    const { examId } = await publishedExam();
    const first = await startExam(student, examId);
    expect(await startExam(student, examId)).toBe(first);
    expect(await prisma.examResult.count({ where: { examId } })).toBe(1);
  });

  it("attempt limit → SU_EXAM_ATTEMPTS_EXCEEDED", async () => {
    const { examId } = await strictExam(1);
    const id = await startExam(student, examId);
    await finishAttempt(student, id);
    expect(await suCode(() => startExam(student, examId))).toBe("SU_EXAM_ATTEMPTS_EXCEEDED");
  });

  it("unpublished exam → SU_EXAM_NOT_OPEN", async () => {
    const examId = await saveExam(teacher, { courseId: w.course.id, kind: "test", title: "Черновик", durationMin: 10, passPercent: 50 });
    expect(await suCode(() => startExam(student, examId))).toBe("SU_EXAM_NOT_OPEN");
  });
});

describe("getAttempt", () => {
  it("getAttempt hides is_correct", async () => {
    const { examId, single, multiple } = await publishedExam();
    const attempt = await getAttempt(student.userId, await startExam(student, examId));
    expect(attempt!.questions.map((q) => q.questionId)).toEqual([single.id, multiple.id]);
    expect(attempt!.questions.map((q) => q.type)).toEqual(["single", "multiple"]);
    for (const q of attempt!.questions) {
      for (const a of q.answers) expect(Object.keys(a).sort()).toEqual(["answerId", "text"]);
    }
    expect(JSON.stringify(attempt)).not.toMatch(/correct/i);
    expect(attempt!.courseId).toBe(w.course.id);
  });

  it("foreign attempt → null", async () => {
    const { examId, single } = await publishedExam();
    const id = await startExam(student, examId);
    expect(await getAttempt(otherStudent.userId, id)).toBeNull();
    expect(await getAttempt(w.teacher.userId, id)).toBeNull();
    expect(await getAttempt(student.userId, 2_000_000_000)).toBeNull();
    // Ответить или завершить чужую попытку не даёт БД.
    expect(await suCode(() => saveAnswer(otherStudent, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] }))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => finishAttempt(otherStudent, id))).toBe("SU_FORBIDDEN");
  });

  it("getAttempt after deadline closes and scores (status expired, score not null)", async () => {
    const { examId, single } = await publishedExam();
    const id = await startExam(student, examId);
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    await expire(id);
    const attempt = await getAttempt(student.userId, id);
    expect(attempt).toMatchObject({ status: "expired", scorePercent: 50, passed: true, remainingMs: 0 });
    expect(attempt!.finishedAt).not.toBeNull();
  });

  it("closed attempt carries points earned per question; an open one does not (0018)", async () => {
    const { examId, single, multiple } = await publishedExam();
    const id = await startExam(student, examId);
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    await saveAnswer(student, { resultId: id, questionId: multiple.id, answerIds: [multiple.answers[0]] });
    const open = await getAttempt(student.userId, id);
    expect(open!.questions.map((q) => q.earned)).toEqual([null, null]);

    await finishAttempt(student, id);
    const done = await getAttempt(student.userId, id);
    // один верный из двух у вопроса с несколькими ответами — половина балла
    expect(done!.questions.map((q) => q.earned)).toEqual([1, 0.5]);
    expect(done!.scorePercent).toBe(75);
  });
});

describe("getAttemptClock", () => {
  it("clock: remaining time by the DB clock, closed after the deadline, foreign → null", async () => {
    const { examId } = await publishedExam({ durationMin: 30 });
    const id = await startExam(student, examId);
    const clock = await getAttemptClock(student.userId, id);
    expect(clock!.open).toBe(true);
    expect(clock!.remainingMs).toBeGreaterThan(29 * 60_000);
    expect(clock!.remainingMs).toBeLessThanOrEqual(30 * 60_000);
    expect(await getAttemptClock(otherStudent.userId, id)).toBeNull();

    // Через действие: студент из сессии; чужая попытка — closed.
    session.userId = w.students[0].userId;
    const viaAction = await attemptClockAction(id);
    expect(viaAction.closed).toBe(false);
    session.userId = w.students[1].userId;
    expect(await attemptClockAction(id)).toEqual({ closed: true });
    session.userId = w.students[0].userId;

    // После дедлайна попытка «не идёт», хотя ещё не закрыта (сверка ничего не пишет).
    await expire(id);
    expect(await getAttemptClock(student.userId, id)).toEqual({ open: false, remainingMs: 0 });
    expect((await prisma.examResult.findUniqueOrThrow({ where: { id } })).status).toBe("in_progress");
    expect(await attemptClockAction(id)).toEqual({ closed: true });
  });
});

describe("saveAnswer", () => {
  it("saveAnswer replaces selection", async () => {
    const { examId, single, multiple } = await publishedExam();
    const id = await startExam(student, examId);
    await saveAnswer(student, { resultId: id, questionId: multiple.id, answerIds: [multiple.answers[0], multiple.answers[2]] });
    await saveAnswer(student, { resultId: id, questionId: multiple.id, answerIds: [multiple.answers[1]] });
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[1]] });
    let attempt = await getAttempt(student.userId, id);
    expect(attempt!.selected).toEqual({ [single.id]: [single.answers[1]], [multiple.id]: [multiple.answers[1]] });

    // Пустой выбор снимает ответ.
    await saveAnswer(student, { resultId: id, questionId: multiple.id, answerIds: [] });
    attempt = await getAttempt(student.userId, id);
    expect(attempt!.selected).toEqual({ [single.id]: [single.answers[1]] });
  });

  it("answer of another question is refused by the database", async () => {
    const { examId, single, multiple } = await publishedExam();
    const id = await startExam(student, examId);
    // Составной внешний ключ (answer_id, question_id): вариант другого вопроса не подставить.
    await expect(saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [multiple.answers[0]] })).rejects.toThrow();
    // Два ответа в вопросе с одним вариантом — правило БД.
    expect(await suCode(() => saveAnswer(student, { resultId: id, questionId: single.id, answerIds: single.answers }))).toBe("SU_FORBIDDEN");
  });

  it("saveAnswer after deadline → SU_EXAM_CLOSED", async () => {
    const { examId, single } = await publishedExam();
    const id = await startExam(student, examId);
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    await expire(id);
    expect(await suCode(() => saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[1]] }))).toBe("SU_EXAM_CLOSED");
    expect((await getAttempt(student.userId, id))!.selected).toEqual({ [single.id]: [single.answers[0]] });
  });

  it("schema: answer ids as a comma list, duplicates dropped, blank = no answer", () => {
    expect(saveAnswerSchema.parse({ resultId: "1", questionId: "2", answerIds: "5,3,5" }).answerIds).toEqual([5, 3]);
    expect(saveAnswerSchema.parse({ resultId: "1", questionId: "2", answerIds: "" }).answerIds).toEqual([]);
    expect(saveAnswerSchema.safeParse({ resultId: "1", questionId: "2", answerIds: "1;2" }).success).toBe(false);
    expect(saveAnswerSchema.safeParse({ resultId: "1", questionId: "2", answerIds: "0" }).success).toBe(false);
  });
});

describe("finishAttempt", () => {
  it("finish writes final grade for kind=exam", async () => {
    const { examId, single, multiple } = await strictExam(2);
    const id = await startExam(student, examId);
    await saveAnswer(student, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    await saveAnswer(student, { resultId: id, questionId: multiple.id, answerIds: [multiple.answers[0], multiple.answers[1]] });
    expect(await finishAttempt(student, id)).toBe(100);

    const attempt = await getAttempt(student.userId, id);
    expect(attempt).toMatchObject({ status: "finished", scorePercent: 100, passed: true });
    const grade = await prisma.grade.findFirst({ where: { studentId: w.students[0].id, courseId: w.course.id, kind: "final" } });
    expect(grade).toMatchObject({ value: 5, examResultId: id });
  });

  it("finish of a test (kind=test) writes no grade; finishing twice keeps the score", async () => {
    const { examId, single } = await publishedExam({ passPercent: 60 });
    const id = await startExam(otherStudent, examId);
    await saveAnswer(otherStudent, { resultId: id, questionId: single.id, answerIds: [single.answers[0]] });
    expect(await finishAttempt(otherStudent, id)).toBe(50);
    expect(await finishAttempt(otherStudent, id)).toBe(50);
    expect(await getAttempt(otherStudent.userId, id)).toMatchObject({ status: "finished", scorePercent: 50, passed: false });
    expect(await prisma.grade.count({ where: { examResultId: id } })).toBe(0);
  });
});

describe("lists", () => {
  it("listMyAttempts newest first", async () => {
    const { examId } = await publishedExam({ title: "История" });
    const third: Actor = { userId: w.students[2].userId, role: "student" };
    const first = await startExam(third, examId);
    await finishAttempt(third, first);
    const second = await startExam(third, examId);

    const rows = await listMyAttempts(third.userId);
    const mine = rows!.filter((r) => r.examId === examId);
    expect(mine.map((r) => r.resultId)).toEqual([second, first]);
    expect(mine[0]).toMatchObject({ attemptNo: 2, status: "in_progress", title: "История", kind: "test", scorePercent: null, passed: null, finishedAt: null });
    expect(mine[1]).toMatchObject({ attemptNo: 1, status: "finished", scorePercent: 0, passed: false });
    expect(mine[1].finishedAt).toBeInstanceOf(Date);
    expect(mine[0].courseId).toBe(w.course.id);
    // Всё по убыванию начала: самые свежие попытки сверху.
    const starts = rows!.map((r) => r.startedAt.getTime());
    expect(starts).toEqual([...starts].sort((a, b) => b - a));
    expect(await listMyAttempts(w.teacher.userId)).toBeNull();
  });

  it("listMyAttempts closes abandoned attempts first", async () => {
    const { examId } = await publishedExam();
    const id = await startExam(student, examId);
    await expire(id);
    const row = (await listMyAttempts(student.userId))!.find((r) => r.resultId === id);
    expect(row).toMatchObject({ status: "expired", scorePercent: 0 });
  });

  it("listMyExams: available, upcoming, done with attempts and best result", async () => {
    const open = await publishedExam({ title: "Открыт", maxAttempts: 2 });
    const later = await publishedExam({ title: "Позже", opensAt: new Date(Date.now() + 24 * HOUR) });
    const used = await strictExam(1);
    const draft = await saveExam(teacher, { courseId: w.course.id, kind: "test", title: "Не опубликован", durationMin: 10, passPercent: 50 });

    const inProgress = await startExam(student, open.examId);
    const done = await startExam(student, used.examId);
    await saveAnswer(student, { resultId: done, questionId: used.single.id, answerIds: [used.single.answers[0]] });
    await finishAttempt(student, done);

    const my = (await listMyExams(student.userId))!;
    const find = (list: typeof my.available, id: number) => list.find((e) => e.examId === id);
    expect(find(my.available, open.examId)).toMatchObject({ title: "Открыт", kind: "test", attemptsUsed: 1, maxAttempts: 2, canStart: true, inProgressResultId: inProgress, bestScore: null });
    expect(find(my.upcoming, later.examId)).toMatchObject({ canStart: false, inProgressResultId: null, attemptsUsed: 0 });
    expect(find(my.done, used.examId)).toMatchObject({ kind: "exam", attemptsUsed: 1, maxAttempts: 1, canStart: false, bestScore: 50, passed: true, durationMin: 30 });
    const all = [...my.available, ...my.upcoming, ...my.done];
    expect(all.some((e) => e.examId === draft)).toBe(false);
    expect(all.find((e) => e.examId === open.examId)!.subject).toBeTruthy();

    // Чужой курс не виден; не студент — null.
    expect(await listMyExams(w.teacher.userId)).toBeNull();
  });
});

describe("actions", () => {
  it("startExamAction starts and redirects to the attempt", async () => {
    const { examId } = await publishedExam();
    session.userId = w.students[0].userId;
    redirect.mockClear();
    await startExamAction({}, form({ examId }));
    const id = (await prisma.examResult.findFirstOrThrow({ where: { examId }, select: { id: true } })).id;
    expect(redirect).toHaveBeenCalledWith(`/student/exams/attempt/${id}`);
  });

  it("saveAnswerAction reports a closed attempt; finishAttemptAction closes it", async () => {
    const { examId, single } = await publishedExam();
    session.userId = w.students[0].userId;
    const id = await startExam(student, examId);
    const ok = await saveAnswerAction({}, form({ resultId: id, questionId: single.id, answerIds: String(single.answers[0]) }));
    expect(ok).toMatchObject({ ok: true });
    expect(ok.closed).toBeFalsy();

    await expire(id);
    const late = await saveAnswerAction({}, form({ resultId: id, questionId: single.id, answerIds: String(single.answers[1]) }));
    expect(late).toMatchObject({ ok: false, closed: true });

    expect(await finishAttemptAction({}, form({ resultId: id }))).toMatchObject({ ok: true });
    expect(await getAttempt(student.userId, id)).toMatchObject({ status: "expired", scorePercent: 50 });
  });
});
