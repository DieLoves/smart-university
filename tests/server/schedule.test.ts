import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withActor, type Actor } from "@/server/db";
import { parseDbError } from "@/server/db-errors";
import { writeErrorState } from "@/server/forms";
import { getWeek, getWeekConflicts, listCoursesForLesson, listScheduleTargets } from "@/server/schedule/queries";
import { createLesson, deleteLesson, updateLesson } from "@/server/schedule/service";
import { createLessonAction, deleteLessonAction, updateLessonAction } from "@/server/schedule/actions";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
const extraSubjects: number[] = [];
const WEEK = "2031-03-10"; // Monday
const DAY1 = "2031-03-11";
const DAY2 = "2031-03-12";
const NEXT_WEEK_DAY = "2031-03-18";

let admin: Actor;
let teacher: Actor;
let w: World;
let course2: number;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  session.userId = u.id;

  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    // course 2: other teacher, other group, same period
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
       VALUES ($1, $2, $3, $4, 72) RETURNING id`,
      [w.otherTeacher.id, w.subject.id, w.otherGroup.id, w.period.id],
    );
    course2 = rows[0].id;
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  teacher = { userId: w.teacher.userId, role: "teacher" };
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const { rows } = await c.query<{ id: number }>(
      "SELECT id FROM teacher_subjects WHERE (group_id = ANY($1) OR subject_id = ANY($2)) AND id <> $3",
      [[w.group.id, w.otherGroup.id], extraSubjects, w.course.id],
    );
    const ids = rows.map((r) => r.id);
    await c.query("DELETE FROM attendance WHERE lesson_id IN (SELECT id FROM schedule WHERE course_id = ANY($1))", [[w.course.id, ...ids]]);
    await c.query("DELETE FROM schedule WHERE course_id = ANY($1)", [ids]);
    await c.query("DELETE FROM enrollments WHERE course_id = ANY($1)", [ids]);
    await c.query("DELETE FROM audit_logs WHERE table_name IN ('teacher_subjects', 'enrollments', 'schedule') AND record_id = ANY($1)", [ids]);
    await c.query("DELETE FROM teacher_subjects WHERE id = ANY($1)", [ids]);
    await removeWorlds(c, [w]);
    await c.query("DELETE FROM subjects WHERE id = ANY($1)", [extraSubjects]);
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

const form = (fields: Record<string, string | number | undefined>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.set(k, String(v));
  return fd;
};

describe("getWeek", () => {
  it("returns only the lessons of the group / teacher / room inside the week", async () => {
    const inside = await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: DAY1, pair: 0, topic: "Тема" });
    await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: NEXT_WEEK_DAY, pair: 0 });
    // another group, teacher and room, same slot
    await createLesson(admin, { courseId: course2, classroomId: w.otherClassroom.id, date: DAY1, pair: 0 });

    const byGroup = await getWeek({ view: "group", id: w.group.id, week: WEEK });
    expect(byGroup.map((l) => l.lessonId)).toEqual([inside.id]);
    expect(byGroup[0]).toMatchObject({ day: DAY1, pair: 0, topic: "Тема", courseId: w.course.id, classroomId: w.classroom.id });

    const byTeacher = await getWeek({ view: "teacher", id: w.teacher.id, week: WEEK });
    expect(byTeacher.map((l) => l.lessonId)).toEqual([inside.id]);

    const byRoom = await getWeek({ view: "room", id: w.classroom.id, week: WEEK });
    expect(byRoom.map((l) => l.lessonId)).toEqual([inside.id]);

    expect(await getWeek({ view: "group", id: w.group.id, week: "2031-03-17" })).toHaveLength(1);
  });

  it("week boundary is local: Sunday 23:30 in, Monday 00:30 next week", async () => {
    await ownerPool.query(
      "INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at) VALUES ($1, $2, $3, $4), ($1, $2, $5, $6)",
      [w.course.id, w.classroom.id, "2031-03-16T23:30:00+05:00", "2031-03-17T00:10:00+05:00", "2031-03-17T00:30:00+05:00", "2031-03-17T00:50:00+05:00"],
    );
    const thisWeek = await getWeek({ view: "group", id: w.group.id, week: WEEK });
    const nextWeek = await getWeek({ view: "group", id: w.group.id, week: "2031-03-17" });
    expect(thisWeek.some((l) => l.day === "2031-03-16" && l.pair === null)).toBe(true);
    expect(thisWeek.some((l) => l.day === "2031-03-17")).toBe(false);
    expect(nextWeek.some((l) => l.day === "2031-03-17" && l.pair === null)).toBe(true);
    expect(nextWeek.some((l) => l.day === "2031-03-16")).toBe(false);
  });
});

async function extraCourse(teacherId: number, groupId: number): Promise<number> {
  const subj = (
    await ownerPool.query<{ id: number }>(
      `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 3, 48) RETURNING id`,
      [`Конфликт ${tag}${extraSubjects.length}`, `CF-${tag}${extraSubjects.length}`],
    )
  ).rows[0].id;
  extraSubjects.push(subj);
  return (
    await ownerPool.query<{ id: number }>(
      `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours) VALUES ($1, $2, $3, $4, 36) RETURNING id`,
      [teacherId, subj, groupId, w.period.id],
    )
  ).rows[0].id;
}

describe("lesson writes", () => {
  it("teacher busy, room busy, group busy are told apart and shown as a form-level message", async () => {
    // course 1: teacher T, group G; occupies DAY2 pair 1 in room R
    await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: DAY2, pair: 1 });

    const sameTeacher = await extraCourse(w.teacher.id, w.otherGroup.id);
    const teacherErr = await caught(() =>
      createLesson(admin, { courseId: sameTeacher, classroomId: w.otherClassroom.id, date: DAY2, pair: 1 }),
    );
    expect(parseDbError(teacherErr)?.code).toBe("SU_SCHEDULE_TEACHER_BUSY");

    const sameRoom = await extraCourse(w.otherTeacher.id, w.otherGroup.id);
    const roomErr = await caught(() =>
      createLesson(admin, { courseId: sameRoom, classroomId: w.classroom.id, date: DAY2, pair: 1 }),
    );
    expect(parseDbError(roomErr)?.code).toBe("SU_SCHEDULE_ROOM_BUSY");

    const sameGroup = await extraCourse(w.otherTeacher.id, w.group.id);
    const groupErr = await caught(() =>
      createLesson(admin, { courseId: sameGroup, classroomId: w.otherClassroom.id, date: DAY2, pair: 1 }),
    );
    expect(parseDbError(groupErr)?.code).toBe("SU_SCHEDULE_GROUP_BUSY");

    for (const e of [teacherErr, roomErr, groupErr]) {
      const state = writeErrorState(e, {}, { operation: "save" });
      expect(state).toEqual({ ok: false, message: expect.stringMatching(/^(преподаватель|аудитория|группа) .*занят/) });
    }
  });

  it("moving a lesson to the next pair does not conflict with itself", async () => {
    const { id } = await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-14", pair: 2 });
    await updateLesson(admin, { lessonId: id, classroomId: w.classroom.id, date: "2031-03-14", pair: 3, topic: "Перенос" });
    const row = await prisma.lesson.findUniqueOrThrow({ where: { id } });
    expect(row.startsAt.toISOString()).toBe("2031-03-14T09:30:00.000Z");
    expect(row.topic).toBe("Перенос");
    // overlapping pairs are impossible; a free neighbouring pair of the same course is fine
    await updateLesson(admin, { lessonId: id, classroomId: w.otherClassroom.id, date: "2031-03-14", pair: 4 });
    const moved = await prisma.lesson.findUniqueOrThrow({ where: { id } });
    expect(moved.classroomId).toBe(w.otherClassroom.id);
    expect(moved.topic).toBeNull();
  });

  it("deleteLesson refuses a lesson with attendance, deletes a free one", async () => {
    const busy = await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-15", pair: 0 });
    await withActor(admin, (tx) =>
      tx.attendance.create({ data: { lessonId: busy.id, studentId: w.students[0].id, status: "present" } }),
    );
    const err = await caught(() => deleteLesson(admin, busy.id));
    expect(parseDbError(err)?.code).toBe("SU_FORBIDDEN");
    expect(writeErrorState(err, {}, { operation: "delete" })).toEqual({
      ok: false,
      message: "у занятия есть отметки посещаемости или оценки — удалить его нельзя, перенесите его",
    });
    expect(await prisma.lesson.count({ where: { id: busy.id } })).toBe(1);

    const free = await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-15", pair: 1 });
    await deleteLesson(admin, free.id);
    expect(await prisma.lesson.count({ where: { id: free.id } })).toBe(0);
  });

  it("a teacher actor cannot create a lesson (DB guard)", async () => {
    const err = await caught(() =>
      createLesson(teacher, { courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-15", pair: 4 }),
    );
    expect(parseDbError(err)?.code).toBe("SU_FORBIDDEN");
  });
});

describe("lesson actions", () => {
  it("validates the form and writes through adminAction", async () => {
    const bad = await createLessonAction({}, form({ courseId: w.course.id, classroomId: w.classroom.id, date: "nope", pair: 9 }));
    expect(bad.fieldErrors).toMatchObject({ date: ["Укажите дату"], pair: ["Выберите пару"] });

    const ok = await createLessonAction(
      {},
      form({ courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-14", pair: 0, topic: "  " }),
    );
    expect(ok).toEqual({ ok: true, message: "Занятие добавлено" });
    const created = await prisma.lesson.findFirstOrThrow({
      where: { courseId: w.course.id, startsAt: new Date("2031-03-14T04:00:00Z") },
    });
    expect(created.topic).toBeNull();

    const clash = await createLessonAction(
      {},
      form({ courseId: w.course.id, classroomId: w.classroom.id, date: "2031-03-14", pair: 0 }),
    );
    expect(clash.ok).toBe(false);
    expect(clash.message).toMatch(/занят/);

    const upd = await updateLessonAction(
      {},
      form({ lessonId: created.id, classroomId: w.classroom.id, date: "2031-03-14", pair: 1, topic: "Новая тема" }),
    );
    expect(upd).toEqual({ ok: true, message: "Занятие сохранено" });

    const del = await deleteLessonAction({}, form({ id: created.id }));
    expect(del).toEqual({ ok: true, message: "Занятие удалено" });
  });
});

describe("other queries", () => {
  it("getWeekConflicts is empty (the trigger keeps it so); targets and courses list the world", async () => {
    expect(await getWeekConflicts(WEEK)).toEqual([]);
    const targets = await listScheduleTargets();
    expect(targets.groups.some((g) => g.id === w.group.id)).toBe(true);
    expect(targets.teachers.some((t) => t.id === w.teacher.id)).toBe(true);
    expect(targets.rooms.some((r) => r.id === w.classroom.id)).toBe(true);
    const { courses } = await listCoursesForLesson(w.period.id);
    const mine = courses.find((c) => c.id === w.course.id);
    expect(mine?.label.split(" · ")).toHaveLength(3);
  });
});
