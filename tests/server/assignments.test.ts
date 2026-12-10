import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { writeErrorState } from "@/server/forms";
import { listAssignments } from "@/server/assignments/queries";
import { assignmentSchema, reassignSchema } from "@/server/assignments/schemas";
import { createAssignment, deleteAssignment, reassignTeacher } from "@/server/assignments/service";
import { createAssignmentAction, deleteAssignmentAction, reassignTeacherAction } from "@/server/assignments/actions";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: 0 }));
vi.mock("@/server/auth/session", () => ({ requireRole: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
let admin: Actor;
let teacher: Actor;
let w: World;
const extraSubjects: number[] = [];

async function newSubject(name: string): Promise<number> {
  const { rows } = await ownerPool.query<{ id: number }>(
    "INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 3, 48) RETURNING id",
    [`${name} ${tag}`, `${name.slice(0, 3).toUpperCase()}-${tag}`],
  );
  extraSubjects.push(rows[0].id);
  return rows[0].id;
}

const lesson = (courseId: number, classroomId: number, from: string, to: string) =>
  ownerPool.query(
    "INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at) VALUES ($1, $2, $3, $4)",
    [courseId, classroomId, from, to],
  );

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  admin = { userId: u.id, role: "admin" };
  session.userId = u.id;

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
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    // Courses of the world's groups created by these tests (the world's own course goes in removeWorlds).
    const { rows } = await c.query<{ id: number }>(
      "SELECT id FROM teacher_subjects WHERE (group_id = ANY($1) OR subject_id = ANY($2)) AND id <> $3",
      [[w.group.id, w.otherGroup.id], extraSubjects, w.course.id],
    );
    const ids = rows.map((r) => r.id);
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

describe("assignments", () => {
  it("create assignment enrolls group students", async () => {
    const subjectId = await newSubject("Enroll");
    const id = await createAssignment(admin, {
      teacherId: w.teacher.id,
      subjectId,
      groupId: w.group.id,
      periodId: w.period.id,
      hours: 36,
    });
    expect(id.enrolled).toBe(w.students.length);
    expect(await prisma.enrollment.count({ where: { courseId: id.id } })).toBe(w.students.length);
  });

  it("enrolls only studying, non-archived students", async () => {
    const subjectId = await newSubject("Archived");
    await ownerPool.query("UPDATE students SET status = 'academic_leave' WHERE id = $1", [w.students[0].id]);
    try {
      const res = await createAssignment(admin, {
        teacherId: w.teacher.id,
        subjectId,
        groupId: w.group.id,
        periodId: w.period.id,
        hours: 36,
      });
      expect(res.enrolled).toBe(w.students.length - 1);
    } finally {
      await ownerPool.query("UPDATE students SET status = 'studying' WHERE id = $1", [w.students[0].id]);
    }
  });

  it("duplicate subject x group x period goes under subjectId", async () => {
    const fd = form({
      teacherId: w.otherTeacher.id,
      subjectId: w.subject.id,
      groupId: w.group.id,
      periodId: w.period.id,
      hours: 10,
    });
    expect(await createAssignmentAction({}, fd)).toEqual({
      ok: false,
      fieldErrors: { subjectId: ["Эта дисциплина уже назначена группе в этом семестре"] },
    });
  });

  it("create action reports enrolled count", async () => {
    const subjectId = await newSubject("Action");
    const res = await createAssignmentAction(
      {},
      form({ teacherId: w.teacher.id, subjectId, groupId: w.otherGroup.id, periodId: w.period.id, hours: 20 }),
    );
    expect(res).toEqual({ ok: true, message: "Назначено, записано студентов: 0" });
  });

  it("schema validates hours 1..1000 and ids", () => {
    const ok = { teacherId: "1", subjectId: "2", groupId: "3", periodId: "4", hours: "72" };
    expect(assignmentSchema.safeParse(ok).success).toBe(true);
    expect(assignmentSchema.safeParse({ ...ok, hours: "0" }).success).toBe(false);
    expect(assignmentSchema.safeParse({ ...ok, hours: "1001" }).success).toBe(false);
    expect(assignmentSchema.safeParse({ ...ok, teacherId: "" }).success).toBe(false);
    expect(reassignSchema.safeParse({ id: "1", teacherId: "" }).success).toBe(false);
  });

  it("teacher actor cannot create assignment", async () => {
    const subjectId = await newSubject("Forbidden");
    const e = await caught(() =>
      createAssignment(teacher, {
        teacherId: w.teacher.id,
        subjectId,
        groupId: w.group.id,
        periodId: w.period.id,
        hours: 10,
      }),
    );
    expect(String((e as Error).message)).toMatch(/SU_FORBIDDEN/);
    expect(writeErrorState(e).ok).toBe(false);
  });

  it("reassign to busy teacher shows SU_SCHEDULE_TEACHER_BUSY text; free teacher keeps lessons", async () => {
    const subjectId = await newSubject("Busy");
    const { id: other } = await createAssignment(admin, {
      teacherId: w.otherTeacher.id,
      subjectId,
      groupId: w.otherGroup.id,
      periodId: w.period.id,
      hours: 10,
    });
    // w.teacher teaches w.course at T1; otherTeacher teaches `other` at the same time.
    await lesson(w.course.id, w.classroom.id, "2031-03-03 08:00+00", "2031-03-03 09:30+00");
    await lesson(other, w.otherClassroom.id, "2031-03-03 08:30+00", "2031-03-03 10:00+00");

    const e = await caught(() => reassignTeacher(admin, other, w.teacher.id));
    const state = writeErrorState(e);
    expect(state.ok).toBe(false);
    expect(state.message).toBeTruthy();
    expect(String((e as Error).message)).toMatch(/SU_SCHEDULE_TEACHER_BUSY/);
    expect((await prisma.teacherSubject.findUniqueOrThrow({ where: { id: other } })).teacherId).toBe(w.otherTeacher.id);

    // Move the other lesson away: now w.teacher is free.
    await ownerPool.query(
      "UPDATE schedule SET starts_at = '2031-03-04 08:00+00', ends_at = '2031-03-04 09:30+00' WHERE course_id = $1",
      [other],
    );
    await reassignTeacher(admin, other, w.teacher.id);
    const after = await prisma.teacherSubject.findUniqueOrThrow({ where: { id: other } });
    expect(after.teacherId).toBe(w.teacher.id);
    expect(await prisma.lesson.count({ where: { courseId: other } })).toBe(1);
  });

  it("cannot delete assignment with lessons; can delete one with only enrollments", async () => {
    const e = await caught(() => deleteAssignment(admin, w.course.id));
    const state = writeErrorState(e);
    expect(state.ok).toBe(false);
    expect(state.message).toBe("Нельзя удалить: есть связанные записи");
    // The enrollments of the refused delete are still there (all-or-nothing).
    expect(await prisma.enrollment.count({ where: { courseId: w.course.id } })).toBe(w.students.length);

    const subjectId = await newSubject("Deletable");
    const { id } = await createAssignment(admin, {
      teacherId: w.teacher.id,
      subjectId,
      groupId: w.group.id,
      periodId: w.period.id,
      hours: 10,
    });
    await deleteAssignment(admin, id);
    expect(await prisma.teacherSubject.count({ where: { id } })).toBe(0);
    expect(await prisma.enrollment.count({ where: { courseId: id } })).toBe(0);
  });

  it("delete action refuses a course with lessons", async () => {
    const res = await deleteAssignmentAction({}, form({ id: w.course.id }));
    expect(res).toEqual({ ok: false, message: "Нельзя удалить: есть связанные записи" });
  });
});

describe("listAssignments", () => {
  it("defaults to the current period, filters by group and teacher, counts lessons and students", async () => {
    const res = await listAssignments({});
    const cur = res.periods.find((p) => p.current);
    expect(cur?.id).toBe(w.period.id);
    expect(cur?.label).toMatch(/^(Осень|Весна) \d{4}$/);

    const byGroup = await listAssignments({ groupId: w.group.id });
    const row = byGroup.rows.find((r) => r.id === w.course.id);
    expect(row).toMatchObject({
      teacherId: w.teacher.id,
      hours: 72,
      lessonsCount: 1,
      studentsCount: w.students.length,
    });
    expect(byGroup.rows.every((r) => r.group.includes(`G-`))).toBe(true);

    const byTeacher = await listAssignments({ teacherId: w.otherTeacher.id });
    expect(byTeacher.rows.every((r) => r.teacherId === w.otherTeacher.id)).toBe(true);

    const other = res.periods.find((p) => !p.current);
    if (other) {
      const rows = (await listAssignments({ periodId: other.id })).rows;
      expect(rows.find((r) => r.id === w.course.id)).toBeUndefined();
    }
  });

  it("reassign to the current teacher: field error, nothing written", async () => {
    await expect(reassignTeacher(admin, w.course.id, w.teacher.id)).rejects.toThrow("Преподаватель не изменился");
    const res = await reassignTeacherAction({}, form({ id: w.course.id, teacherId: w.teacher.id }));
    expect(res).toEqual({ ok: false, fieldErrors: { teacherId: ["Преподаватель не изменился"] } });
    expect((await prisma.teacherSubject.findUniqueOrThrow({ where: { id: w.course.id } })).teacherId).toBe(w.teacher.id);
  });
});
