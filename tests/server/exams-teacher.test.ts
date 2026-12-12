import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { writeErrorState } from "@/server/forms";
import { getExamForEdit, getExamResults, listCopyTargets, listMyExams } from "@/server/exams/queries";
import { copyExamSchema, saveQuestionSchema, saveExamSchema } from "@/server/exams/schemas";
import {
  deleteExam,
  deleteQuestion,
  moveQuestion,
  publishExam,
  saveExam,
  saveQuestion,
  unpublishExam,
} from "@/server/exams/service";
import { copyExamAction, saveExamAction, saveQuestionAction } from "@/server/exams/actions";
import { ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let w: World;
let w2: World;
let teacher: Actor;
let otherTeacher: Actor;
/** Второй курс w.teacher: та же дисциплина и семестр, группа w.otherGroup — цель копирования (0019). */
let extraCourse: number;

const examInput = (over: Partial<Parameters<typeof saveExam>[1]> = {}) => ({
  courseId: w.course.id,
  kind: "test" as const,
  title: "Контрольная",
  durationMin: 30,
  passPercent: 50,
  ...over,
});

const answers = (...correct: boolean[]) => correct.map((isCorrect, i) => ({ text: `Ответ ${i + 1}`, isCorrect }));

async function newExam(over: Partial<Parameters<typeof saveExam>[1]> = {}): Promise<number> {
  return saveExam(teacher, examInput(over));
}

async function newQuestion(examId: number, flags: boolean[] = [true, false], over: Record<string, unknown> = {}): Promise<number> {
  return saveQuestion(teacher, { examId, text: "Вопрос", type: "single", points: 1, answers: answers(...flags), ...over });
}

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    w2 = await makeWorld(c);
    extraCourse = (
      await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours) VALUES ($1, $2, $3, $4, 36) RETURNING id`,
        [w.teacher.id, w.subject.id, w.otherGroup.id, w.period.id],
      )
    ).rows[0].id;
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
  otherTeacher = { userId: w.otherTeacher.userId, role: "teacher" };
  session.userId = w.teacher.userId;
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const courses = [w.course.id, w2.course.id, extraCourse];
    const users = [w, w2].flatMap((x) => [x.adminUserId, x.teacher.userId, x.otherTeacher.userId, ...x.students.map((s) => s.userId)]);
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
    await c.query(`DELETE FROM audit_logs WHERE table_name = 'teacher_subjects' AND record_id = $1`, [extraCourse]);
    await c.query(`DELETE FROM teacher_subjects WHERE id = $1`, [extraCourse]);
    await removeWorlds(c, [w, w2]);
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

/** Студент начинает попытку (через настоящую процедуру БД) и, если нужно, отмечает ответы и завершает её. */
async function attempt(studentIdx: number, examId: number, pick: number[] | null): Promise<number> {
  const actor: Actor = { userId: w.students[studentIdx].userId, role: "student" };
  return withActor(actor, async (tx) => {
    const [{ id }] = await tx.$queryRaw<{ id: number }[]>`SELECT sp_start_exam(${examId}::int) AS id`;
    if (pick) {
      const q = await tx.question.findFirstOrThrow({ where: { examId }, select: { id: true } });
      for (const answerId of pick) await tx.examResultAnswer.create({ data: { resultId: id, questionId: q.id, answerId } });
      await tx.$queryRaw`SELECT sp_finish_attempt(${id}::int)`;
    }
    return id;
  });
}

describe("saveExam", () => {
  it("teacher creates exam for own course", async () => {
    const id = await newExam({ description: "Описание", maxAttempts: 2 });
    const exam = await getExamForEdit(w.teacher.userId, id);
    expect(exam).toMatchObject({ courseId: w.course.id, kind: "test", title: "Контрольная", description: "Описание", maxAttempts: 2, status: "draft", hasAttempts: false });
    const row = await prisma.exam.findUniqueOrThrow({ where: { id } });
    expect(row.createdBy).toBe(w.teacher.userId);

    await saveExam(teacher, examInput({ examId: id, title: "Новое имя", maxAttempts: undefined }));
    const updated = await getExamForEdit(w.teacher.userId, id);
    expect(updated).toMatchObject({ title: "Новое имя", maxAttempts: null });
  });

  it("teacher cannot create exam for another course", async () => {
    expect(await suCode(() => saveExam(teacher, examInput({ courseId: w2.course.id })))).toBe("SU_NOT_COURSE_TEACHER");
    expect(await suCode(() => saveExam(otherTeacher, examInput()))).toBe("SU_NOT_COURSE_TEACHER");
  });

  it("zod: window, duration, percent and attempts limits", () => {
    const base = { courseId: "1", kind: "exam", title: "T", durationMin: "30", passPercent: "50" };
    expect(saveExamSchema.safeParse({ ...base, kind: "test" }).success).toBe(true);
    const bad = saveExamSchema.safeParse({
      ...base,
      opensAt: "2030-01-02T10:00",
      closesAt: "2030-01-02T09:00",
      durationMin: "301",
      passPercent: "0",
      maxAttempts: "11",
    });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(Object.keys(bad.error.flatten().fieldErrors).sort()).toEqual(["closesAt", "durationMin", "maxAttempts", "passPercent"]);
    const ok = saveExamSchema.parse({ ...base, kind: "test", opensAt: "2030-01-02T10:00", closesAt: "2030-01-02T11:00", maxAttempts: "" });
    expect(ok.closesAt!.getTime() - ok.opensAt!.getTime()).toBe(3_600_000);
    expect(ok.maxAttempts).toBeUndefined();
    const strict = saveExamSchema.safeParse(base); // base.kind = "exam": окно и попытки обязательны
    expect(strict.success).toBe(false);
    if (!strict.success) expect(Object.keys(strict.error.flatten().fieldErrors).sort()).toEqual(["closesAt", "maxAttempts", "opensAt"]);
  });

  it("form action creates an exam and reports DB rules as a message", async () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ courseId: w.course.id, kind: "exam", title: "Из формы", durationMin: 45, passPercent: 60, maxAttempts: 3, opensAt: "2030-01-02T10:00", closesAt: "2030-01-02T12:00" })) fd.set(k, String(v));
    // A new exam redirects to its builder (redirect() throws NEXT_REDIRECT with the target in the digest).
    await expect(saveExamAction({}, fd)).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;.*;\/teacher\/exams\/\d+;/) });
    fd.set("courseId", String(w2.course.id));
    const denied = await saveExamAction({}, fd);
    expect(denied.ok).toBe(false);
    expect(denied.message).toMatch(/преподаватель/);
  });
});

describe("saveQuestion", () => {
  it("saveQuestion replaces answers atomically", async () => {
    const exam = await newExam();
    const q = await newQuestion(exam, [true, false, false]);
    const before = (await getExamForEdit(w.teacher.userId, exam))!.questions[0];
    expect(before.answers.map((a) => a.position)).toEqual([1, 2, 3]);

    await saveQuestion(teacher, { examId: exam, questionId: q, text: "Новый текст", type: "multiple", points: 3, answers: answers(false, true, true, false) });
    const after = (await getExamForEdit(w.teacher.userId, exam))!.questions;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ questionId: q, text: "Новый текст", type: "multiple", points: 3 });
    expect(after[0].answers.map((a) => [a.text, a.isCorrect, a.position])).toEqual([
      ["Ответ 1", false, 1],
      ["Ответ 2", true, 2],
      ["Ответ 3", true, 3],
      ["Ответ 4", false, 4],
    ]);
    expect(after[0].answers.some((a) => before.answers.some((b) => b.answerId === a.answerId))).toBe(false);
  });

  it("a failing rewrite leaves the previous answers intact", async () => {
    const exam = await newExam();
    const q = await newQuestion(exam, [true, false]);
    // Вопрос другого теста: сервис отвергает его после блокировки, до любых записей.
    const other = await newExam();
    expect(await caught(() => saveQuestion(teacher, { examId: other, questionId: q, text: "x", type: "single", points: 1, answers: answers(true, false) }))).toBeDefined();
    const kept = (await getExamForEdit(w.teacher.userId, exam))!.questions[0];
    expect(kept.answers).toHaveLength(2);
    expect(kept.text).toBe("Вопрос");
  });

  it("single with two correct answers rejected by zod (fieldErrors)", async () => {
    const fd = new FormData();
    fd.set("examId", "1");
    fd.set("text", "Вопрос");
    fd.set("type", "single");
    fd.set("points", "1");
    fd.set("answers.0.text", "А");
    fd.set("answers.0.isCorrect", "on");
    fd.set("answers.1.text", "Б");
    fd.set("answers.1.isCorrect", "on");
    const state = await saveQuestionAction({}, fd);
    expect(state.ok).toBe(false);
    expect(state.fieldErrors?.answers?.[0]).toMatch(/ровно один/);
  });

  it("zod parses repeated answers.N.* fields in order, skips blank rows, enforces 2..8 and multiple >= 1 correct", () => {
    const form = (extra: Record<string, string>) => ({ examId: "5", text: "В", type: "multiple", points: "2", ...extra });
    const parsed = saveQuestionSchema.parse(
      form({ "answers.10.text": "Третий", "answers.0.text": "Первый", "answers.0.isCorrect": "on", "answers.2.text": "Второй", "answers.5.text": "  " }),
    );
    expect(parsed.answers).toEqual([
      { text: "Первый", isCorrect: true },
      { text: "Второй", isCorrect: false },
      { text: "Третий", isCorrect: false },
    ]);
    expect(saveQuestionSchema.safeParse(form({ "answers.0.text": "Один" })).success).toBe(false);
    expect(saveQuestionSchema.safeParse(form({ "answers.0.text": "А", "answers.1.text": "Б" })).success).toBe(false);
    const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`answers.${i}.text`, `A${i}`]));
    expect(saveQuestionSchema.safeParse(form({ ...nine, "answers.0.isCorrect": "on" })).success).toBe(false);
  });

  it("edit question after first attempt → SU_FORBIDDEN", async () => {
    const exam = await newExam();
    const q = await newQuestion(exam, [true, false]);
    await publishExam(teacher, exam);
    await attempt(0, exam, null);

    expect(await suCode(() => saveQuestion(teacher, { examId: exam, questionId: q, text: "Правка", type: "single", points: 1, answers: answers(false, true) }))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => newQuestion(exam))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => deleteQuestion(teacher, q))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => deleteExam(teacher, exam))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => saveExam(teacher, examInput({ examId: exam, passPercent: 70 })))).toBe("SU_FORBIDDEN");
    const state = writeErrorState(await caught(() => saveQuestion(teacher, { examId: exam, questionId: q, text: "Правка", type: "single", points: 1, answers: answers(false, true) })));
    expect(state.message).toMatch(/уже есть попытки/);
    // Ответы остались прежними.
    expect((await getExamForEdit(w.teacher.userId, exam))!.questions[0].answers.map((a) => a.isCorrect)).toEqual([true, false]);
  });

  it("published test: questions are frozen until unpublished (0015)", async () => {
    const exam = await newExam();
    const [a, b] = [await newQuestion(exam, [true, false]), await newQuestion(exam, [true, false])];
    await publishExam(teacher, exam);

    const edit = () => saveQuestion(teacher, { examId: exam, questionId: a, text: "Правка", type: "single", points: 1, answers: answers(false, true) });
    expect(await suCode(edit)).toBe("SU_FORBIDDEN");
    expect(await suCode(() => newQuestion(exam))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => deleteQuestion(teacher, a))).toBe("SU_FORBIDDEN");
    expect(await suCode(() => moveQuestion(teacher, b, "up"))).toBe("SU_FORBIDDEN");
    expect(writeErrorState(await caught(edit)).message).toBe("тест опубликован — чтобы изменить вопросы, снимите его с публикации");
    const keys = async () => (await getExamForEdit(w.teacher.userId, exam))!.questions.map((q) => [q.questionId, q.answers.map((x) => x.isCorrect)]);
    expect(await keys()).toEqual([[a, [true, false]], [b, [true, false]]]);

    await unpublishExam(teacher, exam);
    await edit();
    await deleteQuestion(teacher, b);
    expect(await keys()).toEqual([[a, [false, true]]]);
    await publishExam(teacher, exam);
    expect((await getExamForEdit(w.teacher.userId, exam))!.status).toBe("published");
  });

  it("another teacher cannot write questions of the exam", async () => {
    const exam = await newExam();
    expect(await suCode(() => saveQuestion(otherTeacher, { examId: exam, text: "x", type: "single", points: 1, answers: answers(true, false) }))).toBe("SU_NOT_COURSE_TEACHER");
  });
});

describe("order and delete", () => {
  it("moveQuestion swaps positions", async () => {
    const exam = await newExam();
    const [a, b, c] = [await newQuestion(exam), await newQuestion(exam), await newQuestion(exam)];
    const order = async () => (await getExamForEdit(w.teacher.userId, exam))!.questions.map((q) => [q.questionId, q.position]);
    expect(await order()).toEqual([[a, 1], [b, 2], [c, 3]]);

    await moveQuestion(teacher, b, "up");
    expect(await order()).toEqual([[b, 1], [a, 2], [c, 3]]);
    await moveQuestion(teacher, b, "up"); // на краю — без изменений
    expect(await order()).toEqual([[b, 1], [a, 2], [c, 3]]);
    await moveQuestion(teacher, a, "down");
    expect(await order()).toEqual([[b, 1], [c, 2], [a, 3]]);
    await moveQuestion(teacher, a, "down");
    expect(await order()).toEqual([[b, 1], [c, 2], [a, 3]]);
  });

  it("deleteQuestion keeps positions contiguous; deleteExam removes the tree", async () => {
    const exam = await newExam();
    const [a, b, c] = [await newQuestion(exam), await newQuestion(exam), await newQuestion(exam)];
    await deleteQuestion(teacher, b);
    const rest = (await getExamForEdit(w.teacher.userId, exam))!.questions.map((q) => [q.questionId, q.position]);
    expect(rest).toEqual([[a, 1], [c, 2]]);
    await deleteExam(teacher, exam);
    expect(await getExamForEdit(w.teacher.userId, exam)).toBeNull();
    expect(await prisma.answer.count({ where: { question: { examId: exam } } })).toBe(0);
  });
});

describe("publish", () => {
  it("publish without questions → SU_FORBIDDEN (DB text)", async () => {
    const exam = await newExam();
    const e = await caught(() => publishExam(teacher, exam));
    expect(parseDbError(e)?.code).toBe("SU_FORBIDDEN");
    expect(writeErrorState(e).message).toMatch(/нельзя опубликовать/);
  });

  it("publish time comes from the DB clock, not the app server's", async () => {
    const exam = await newExam();
    await newQuestion(exam);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2001-01-01T00:00:00Z")); // часы сервера приложения ушли далеко назад
      await publishExam(teacher, exam);
    } finally {
      vi.useRealTimers();
    }
    const { rows } = await ownerPool.query<{ fresh: boolean }>(
      "SELECT published_at BETWEEN now() - interval '5 minutes' AND now() AS fresh FROM exams WHERE id = $1",
      [exam],
    );
    expect(rows[0].fresh).toBe(true);
  });

  it("publish and unpublish; unpublish is refused once attempts exist", async () => {
    const exam = await newExam();
    await newQuestion(exam);
    await publishExam(teacher, exam);
    await publishExam(teacher, exam); // повторно — без ошибки
    expect((await getExamForEdit(w.teacher.userId, exam))!.status).toBe("published");

    await unpublishExam(teacher, exam);
    expect((await getExamForEdit(w.teacher.userId, exam))!.status).toBe("draft");

    await publishExam(teacher, exam);
    await attempt(0, exam, null);
    expect(await suCode(() => unpublishExam(teacher, exam))).toBe("SU_FORBIDDEN");
    expect((await getExamForEdit(w.teacher.userId, exam))!.status).toBe("published");
  });
});

describe("queries", () => {
  it("foreign exams are invisible", async () => {
    const exam = await newExam();
    expect(await getExamForEdit(w.otherTeacher.userId, exam)).toBeNull();
    expect(await getExamResults(w.otherTeacher.userId, exam)).toBeNull();
    expect((await listMyExams(w.otherTeacher.userId)).some((e) => e.examId === exam)).toBe(false);
  });

  it("listMyExams reports status, counts and average", async () => {
    const exam = await newExam({ title: "Для списка" });
    await newQuestion(exam);
    await newQuestion(exam);
    const draft = (await listMyExams(w.teacher.userId)).find((e) => e.examId === exam)!;
    expect(draft).toMatchObject({ courseId: w.course.id, kind: "test", title: "Для списка", status: "draft", questions: 2, attempts: 0, avgScore: null });
    expect(draft.subject).toBeTruthy();
    expect(draft.groupName).toBeTruthy();
  });

  it("results list every enrolled student, best attempt wins", async () => {
    const exam = await newExam({ passPercent: 60 });
    await newQuestion(exam, [true, false]);
    await publishExam(teacher, exam);
    const correct = (await getExamForEdit(w.teacher.userId, exam))!.questions[0].answers.find((a) => a.isCorrect)!.answerId;

    await attempt(0, exam, []); // 0 %
    await attempt(0, exam, [correct]); // 100 %
    await attempt(1, exam, null); // идёт

    const res = (await getExamResults(w.teacher.userId, exam))!;
    expect(res.rows).toHaveLength(w.students.length);
    const by = new Map(res.rows.map((r) => [r.studentId, r]));
    expect(by.get(w.students[0].id)).toMatchObject({ attempts: 2, bestScore: 100, passed: true, lastStatus: "finished" });
    expect(by.get(w.students[1].id)).toMatchObject({ attempts: 1, bestScore: null, passed: null, lastStatus: "in_progress" });
    expect(by.get(w.students[2].id)).toMatchObject({ attempts: 0, bestScore: null, passed: null, lastStatus: null });
    expect(res.summary).toMatchObject({ studentsCount: 1, attemptsCount: 2, avgScore: 50, passRate: 100 });

    const listed = (await listMyExams(w.teacher.userId)).find((e) => e.examId === exam)!;
    expect(listed).toMatchObject({ attempts: 2, avgScore: 50 });
    expect((await getExamForEdit(w.teacher.userId, exam))!.hasAttempts).toBe(true);
  });
});

describe("copy to other groups (0019)", () => {
  it("listCopyTargets: own courses except the source; a foreign exam → null", async () => {
    const exam = await newExam();
    const targets = await listCopyTargets(w.teacher.userId, exam);
    expect(targets!.map((t) => t.courseId)).toEqual([extraCourse]);
    expect(targets![0].label).toMatch(/ · .+ · /);
    expect(await listCopyTargets(w.otherTeacher.userId, exam)).toBeNull();
  });

  it("copyExamSchema: comma-separated ids, at least one", () => {
    expect(copyExamSchema.parse({ examId: "3", courseIds: "5,7,5" })).toEqual({ examId: 3, courseIds: [5, 7] });
    const empty = copyExamSchema.safeParse({ examId: "3", courseIds: "" });
    expect(empty.success).toBe(false);
    expect(empty.error!.issues[0].message).toBe("Выберите хотя бы одну группу");
  });

  it("copyExamAction copies a published test with its questions; a foreign course is refused", async () => {
    const exam = await newExam({ title: "Копируемый" });
    await newQuestion(exam, [true, false]);
    await newQuestion(exam, [false, true]);
    await publishExam(teacher, exam);

    const fd = new FormData();
    fd.set("examId", String(exam));
    fd.set("courseIds", String(extraCourse));
    const state = await copyExamAction({}, fd);
    expect(state).toEqual({ ok: true, message: "Создана 1 копия" });

    const copies = await prisma.exam.findMany({ where: { courseId: extraCourse, title: "Копируемый" }, include: { questions: { include: { answers: true } } } });
    expect(copies).toHaveLength(1);
    expect(copies[0].publishedAt).not.toBeNull();
    expect(copies[0].questions.map((q) => q.answers.map((a) => a.isCorrect))).toEqual([
      [true, false],
      [false, true],
    ]);

    fd.set("courseIds", String(w2.course.id));
    const refused = await copyExamAction({}, fd);
    expect(refused.ok).toBeFalsy();
    expect(await suCode(() => withActor(teacher, (tx) => tx.$queryRaw`SELECT sp_copy_exam(${exam}::int, ${[w2.course.id]}::int[])`))).toBe("SU_NOT_COURSE_TEACHER");
  });
});
