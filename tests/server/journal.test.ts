import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { writeErrorState } from "@/server/forms";
import { getCellHistory, getCourseRoster, getGradebook, getMyCourse, listMyCourses } from "@/server/journal/queries";
import { saveCell, setLessonTopic } from "@/server/journal/service";
import { cellHistoryAction, saveCellAction, setLessonTopicAction } from "@/server/journal/actions";
import { saveCellSchema } from "@/server/journal/schemas";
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
let lessonA: number; // 1st lesson of w.course
let lessonB: number; // 2nd lesson of w.course
let futureLesson: number;
let foreignLesson: number; // lesson of w2.course
let dayOffset = 0;

async function addLesson(courseId: number, classroomId: number, startsAt: string): Promise<number> {
  const end = new Date(new Date(startsAt).getTime() + 90 * 60_000).toISOString();
  const { rows } = await ownerPool.query<{ id: number }>(
    "INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id",
    [courseId, classroomId, startsAt, end],
  );
  return rows[0].id;
}

const pastDay = () => `2020-03-${String(10 + dayOffset++).padStart(2, "0")}T05:00:00Z`;

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    w2 = await makeWorld(c);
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
  lessonA = await addLesson(w.course.id, w.classroom.id, pastDay());
  lessonB = await addLesson(w.course.id, w.classroom.id, pastDay());
  futureLesson = await addLesson(w.course.id, w.classroom.id, "2099-03-10T05:00:00Z");
  foreignLesson = await addLesson(w2.course.id, w2.classroom.id, pastDay());
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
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
  throw new Error("expected the call to throw");
}

const cell = (studentIdx: number, over: Partial<Parameters<typeof saveCell>[1]> = {}) => ({
  courseId: w.course.id,
  lessonId: lessonA,
  studentId: w.students[studentIdx].id,
  attendance: "none" as const,
  grade: null,
  comment: undefined,
  ...over,
});

const counts = async (lessonId: number, studentId: number) => {
  const q = async (sql: string) => Number((await ownerPool.query(sql, [lessonId, studentId])).rows[0].n);
  return {
    attendance: await q("SELECT count(*) n FROM attendance WHERE lesson_id = $1 AND student_id = $2"),
    grades: await q("SELECT count(*) n FROM grades WHERE lesson_id = $1 AND student_id = $2"),
    gradeHistory: await q(
      "SELECT count(*) n FROM grade_history h JOIN grades g ON g.id = h.grade_id WHERE g.lesson_id = $1 AND g.student_id = $2",
    ),
    audit: await q(
      `SELECT count(*) n FROM audit_logs WHERE table_name = 'attendance'
         AND COALESCE(new_data, old_data) ->> 'lesson_id' = $1::text AND COALESCE(new_data, old_data) ->> 'student_id' = $2::text`,
    ),
  };
};

describe("saveCell", () => {
  it("saveCell writes grade and attendance in one transaction", async () => {
    await saveCell(teacher, cell(0, { attendance: "present", grade: 5, comment: "Отлично" }));
    const book = await getGradebook(teacher.userId, w.course.id);
    expect(book!.cells[`${w.students[0].id}:${lessonA}`]).toEqual({ attendance: "present", grade: 5, comment: "Отлично" });
    const g = await prisma.grade.findFirstOrThrow({ where: { lessonId: lessonA, studentId: w.students[0].id } });
    expect(g).toMatchObject({ kind: "current", value: 5, createdBy: teacher.userId, courseId: w.course.id });
    // comment lives on the grade, not on the attendance row
    const a = await prisma.attendance.findFirstOrThrow({ where: { lessonId: lessonA, studentId: w.students[0].id } });
    expect(a.comment).toBeNull();
  });

  it("a student of another group is refused and nothing is written", async () => {
    // the student of another world is not enrolled in this course
    const stranger = w2.students[0].id;
    const err = await caught(() => saveCell(teacher, cell(0, { studentId: stranger, attendance: "present", grade: 4 })));
    expect(parseDbError(err)?.code).toBe("SU_NOT_ENROLLED");
    expect(await counts(lessonA, stranger)).toMatchObject({ attendance: 0, grades: 0 });
  });

  it("saveCell with attendance none deletes the mark", async () => {
    await saveCell(teacher, cell(1, { attendance: "absent" }));
    expect((await counts(lessonA, w.students[1].id)).attendance).toBe(1);
    await saveCell(teacher, cell(1, { attendance: "none" }));
    expect((await counts(lessonA, w.students[1].id)).attendance).toBe(0);
    const book = await getGradebook(teacher.userId, w.course.id);
    expect(book!.cells[`${w.students[1].id}:${lessonA}`]).toBeUndefined();
  });

  it("removing the grade deletes it and moves the comment to the attendance row", async () => {
    await saveCell(teacher, cell(1, { lessonId: lessonB, attendance: "late", grade: 3, comment: "Пришёл позже" }));
    await saveCell(teacher, cell(1, { lessonId: lessonB, attendance: "late", grade: null, comment: "Пришёл позже" }));
    expect((await counts(lessonB, w.students[1].id)).grades).toBe(0);
    const a = await prisma.attendance.findFirstOrThrow({ where: { lessonId: lessonB, studentId: w.students[1].id } });
    expect(a.comment).toBe("Пришёл позже");
  });

  it("same cell saved twice writes no extra history", async () => {
    const input = cell(2, { attendance: "present", grade: 4, comment: "ok" });
    await saveCell(teacher, input);
    const before = await counts(lessonA, w.students[2].id);
    const notifs = await prisma.notification.count({ where: { recipientUserId: w.students[2].userId } });
    await saveCell(teacher, input);
    expect(await counts(lessonA, w.students[2].id)).toEqual(before);
    expect(await prisma.notification.count({ where: { recipientUserId: w.students[2].userId } })).toBe(notifs);
  });

  it("teacher of another course → SU_NOT_COURSE_TEACHER, nothing written", async () => {
    const before = await counts(lessonB, w.students[0].id);
    const err = await caught(() => saveCell(otherTeacher, cell(0, { lessonId: lessonB, attendance: "absent", grade: 2 })));
    expect(parseDbError(err)?.code).toBe("SU_NOT_COURSE_TEACHER");
    expect(await counts(lessonB, w.students[0].id)).toEqual(before);
    expect(before).toMatchObject({ attendance: 0, grades: 0 });
  });

  it("student not enrolled → SU_NOT_ENROLLED", async () => {
    await ownerPool.query("UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2", [
      w.students[0].id,
      w.course.id,
    ]);
    try {
      const err = await caught(() => saveCell(teacher, cell(0, { lessonId: lessonB, attendance: "present" })));
      expect(parseDbError(err)?.code).toBe("SU_NOT_ENROLLED");
      const err2 = await caught(() => saveCell(teacher, cell(0, { lessonId: lessonB, grade: 4 })));
      expect(parseDbError(err2)?.code).toBe("SU_NOT_ENROLLED");
    } finally {
      await ownerPool.query("UPDATE enrollments SET status = 'active' WHERE student_id = $1 AND course_id = $2", [
        w.students[0].id,
        w.course.id,
      ]);
    }
  });

  it("lessonId of another course rejected", async () => {
    // the pair (own courseId, foreign lessonId) is refused by the service before any write
    const forged = cell(0, { lessonId: foreignLesson, attendance: "present", grade: 5 });
    const err = await caught(() => saveCell(teacher, forged));
    expect(writeErrorState(err, {}, { operation: "save" })).toEqual({
      ok: false,
      fieldErrors: { lessonId: ["Занятие не относится к этому курсу"] },
    });
    expect(await counts(foreignLesson, w.students[0].id)).toMatchObject({ attendance: 0, grades: 0 });
    // and the database refuses the same write on its own, whoever calls
    const dbErr = await caught(() =>
      withActor(teacher, (tx) =>
        tx.attendance.create({ data: { lessonId: foreignLesson, studentId: w.students[0].id, status: "present" } }),
      ),
    );
    expect(parseDbError(dbErr)?.code).toBe("SU_NOT_COURSE_TEACHER");
  });

  it("action rejects a grade outside 2..5 and takes the teacher from the session", async () => {
    expect(saveCellSchema.safeParse({ courseId: "1", lessonId: "1", studentId: "1", attendance: "none", grade: "7" }).success).toBe(false);
    expect(saveCellSchema.safeParse({ courseId: "1", lessonId: "1", studentId: "1", attendance: "none", grade: "" }).data?.grade).toBeNull();

    const fd = new FormData();
    for (const [k, v] of Object.entries({ courseId: w.course.id, lessonId: lessonB, studentId: w.students[2].id, attendance: "excused", grade: "", comment: "Справка" })) {
      fd.set(k, String(v));
    }
    session.userId = w.otherTeacher.userId;
    expect(await saveCellAction({ ok: false }, fd)).toMatchObject({ ok: false });
    session.userId = w.teacher.userId;
    expect(await saveCellAction({ ok: false }, fd)).toMatchObject({ ok: true });
    const a = await prisma.attendance.findFirstOrThrow({ where: { lessonId: lessonB, studentId: w.students[2].id } });
    expect(a).toMatchObject({ status: "excused", comment: "Справка" });
  });
});

describe("gradebook queries", () => {
  it("getGradebook of a foreign course → null", async () => {
    expect(await getGradebook(otherTeacher.userId, w.course.id)).toBeNull();
    expect(await getCourseRoster(otherTeacher.userId, w.course.id)).toBeNull();
    expect(await getCellHistory(otherTeacher.userId, { courseId: w.course.id, lessonId: lessonA, studentId: w.students[0].id })).toBeNull();
    expect(await getGradebook(teacher.userId, 2_000_000_000)).toBeNull();
  });

  it("returns past lessons ascending without future ones, roster sorted", async () => {
    const book = await getGradebook(teacher.userId, w.course.id);
    expect(book!.lessons.map((l) => l.lessonId)).toEqual([lessonA, lessonB]);
    expect(book!.lessons.map((l) => l.lessonId)).not.toContain(futureLesson);
    expect(book!.students).toHaveLength(3);
    expect(book!.course.groupName).toContain("G-");
  });

  it("history of a cell of another course's lesson → null", async () => {
    expect(await getCellHistory(teacher.userId, { courseId: w.course.id, lessonId: foreignLesson, studentId: w.students[0].id })).toBeNull();
  });

  it("history shows grade 3 → 4 and attendance absent → late in time order", async () => {
    const s = w.students[0].id;
    const lesson = await addLesson(w.course.id, w.classroom.id, pastDay());
    const base = { lessonId: lesson, studentId: s };
    await saveCell(teacher, cell(0, { ...base, attendance: "absent", grade: 3 }));
    await saveCell(teacher, cell(0, { ...base, attendance: "late", grade: 4 }));
    await saveCell(teacher, cell(0, { ...base, attendance: "late", grade: 4, comment: "Исправил" }));
    await saveCell(teacher, cell(0, { ...base, attendance: "none", grade: null }));

    const h = (await getCellHistory(teacher.userId, { courseId: w.course.id, lessonId: lesson, studentId: s }))!;
    expect(h.map((e) => e.text)).toEqual([
      "Оценка выставлена: 3",
      "Посещаемость отмечена: н",
      "Оценка: 3 → 4",
      "Посещаемость: н → оп",
      "комментарий: «Исправил»",
      "Оценка снята (была 4); комментарий удалён (был «Исправил»)",
      "Посещаемость снята (была оп)",
    ]);
    expect(h.every((e) => e.actor === "teacher")).toBe(true);
    const times = h.map((e) => e.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("debt flag follows v_academic_debts", async () => {
    // student 0 gets a low average in this course, student 1 does not
    for (let i = 0; i < 3; i++) {
      const lesson = await addLesson(w.course.id, w.classroom.id, pastDay());
      await saveCell(teacher, cell(0, { lessonId: lesson, grade: 2 }));
    }
    await saveCell(teacher, cell(1, { lessonId: lessonA, grade: 5 }));
    const book = await getGradebook(teacher.userId, w.course.id);
    const { rows } = await ownerPool.query<{ student_id: number }>(
      "SELECT DISTINCT student_id FROM v_academic_debts WHERE course_id = $1",
      [w.course.id],
    );
    const inView = new Set(rows.map((r) => r.student_id));
    for (const s of book!.students) {
      const idx = w.students.findIndex((x) => x.id === s.studentId);
      expect(s.debt).toBe(inView.has(w.students[idx].id));
    }
    expect(book!.students.find((s) => s.studentId === w.students[0].id)!.debt).toBe(true);
    expect(book!.students.find((s) => s.studentId === w.students[1].id)!.debt).toBe(false);
    const roster = await getCourseRoster(teacher.userId, w.course.id);
    expect(roster!.find((s) => s.studentId === w.students[0].id)!.debts).toContain("low_grade");
  });

  it("listMyCourses shows counts for the current period", async () => {
    const mine = await listMyCourses(teacher.userId);
    const row = mine.find((c) => c.courseId === w.course.id)!;
    expect(row).toMatchObject({ students: 3, lessons: 7, hours: 72 });
    expect(typeof row.avg).toBe("number");
    expect(await listMyCourses(otherTeacher.userId)).not.toContainEqual(expect.objectContaining({ courseId: w.course.id }));
  });
});

describe("setLessonTopic", () => {
  it("course teacher sets the topic, another teacher is refused", async () => {
    await setLessonTopic(teacher, { lessonId: lessonA, topic: "Интегралы" });
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lessonA } })).topic).toBe("Интегралы");
    const err = await caught(() => setLessonTopic(otherTeacher, { lessonId: lessonA, topic: "Чужая" }));
    expect(parseDbError(err)?.code).toBe("SU_FORBIDDEN");

    const fd = new FormData();
    fd.set("lessonId", String(lessonA));
    fd.set("topic", "");
    expect(await setLessonTopicAction({ ok: false }, fd)).toMatchObject({ ok: true });
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lessonA } })).topic).toBeNull();
  });
});

describe("setLessonTopic on a missing lesson", () => {
  it("a lesson that does not exist → «Занятие не найдено», not a raw Prisma error", async () => {
    const missing = 2_000_000_000;
    const err = await caught(() => setLessonTopic(teacher, { lessonId: missing, topic: "Тема" }));
    expect(writeErrorState(err, {}, { operation: "save" })).toEqual({
      ok: false,
      fieldErrors: { lessonId: ["Занятие не найдено"] },
    });

    const fd = new FormData();
    fd.set("lessonId", String(missing));
    fd.set("topic", "Тема");
    expect(await setLessonTopicAction({ ok: false }, fd)).toEqual({
      ok: false,
      fieldErrors: { lessonId: ["Занятие не найдено"] },
    });
  });
});

describe("course header and cell history for the UI", () => {
  it("getMyCourse gives the course of its teacher only", async () => {
    expect(await getMyCourse(teacher.userId, w.course.id)).toMatchObject({ courseId: w.course.id, groupName: expect.stringContaining("G-") });
    expect(await getMyCourse(otherTeacher.userId, w.course.id)).toBeNull();
    expect(await getMyCourse(teacher.userId, 2_000_000_000)).toBeNull();
  });

  it("cellHistoryAction returns the session teacher's cell history with display dates", async () => {
    const lesson = await addLesson(w.course.id, w.classroom.id, pastDay());
    const ref = { courseId: w.course.id, lessonId: lesson, studentId: w.students[1].id };
    await saveCell(teacher, cell(1, { lessonId: lesson, attendance: "present", grade: 5 }));

    session.userId = w.teacher.userId;
    const mine = await cellHistoryAction(ref);
    expect(mine).toMatchObject({
      ok: true,
      entries: [
        { text: "Оценка выставлена: 5", actor: "teacher" },
        { text: "Посещаемость отмечена: +", actor: "teacher" },
      ],
    });
    expect(mine.ok && typeof mine.entries[0].at).toBe("string");

    // the teacher comes from the session: another teacher gets nothing for the same cell
    session.userId = w.otherTeacher.userId;
    expect(await cellHistoryAction(ref)).toEqual({ ok: false, message: "Ячейка не найдена" });
    session.userId = w.teacher.userId;
    expect(await cellHistoryAction({ ...ref, lessonId: -1 })).toEqual({ ok: false, message: "Ячейка не найдена" });
  });
});
