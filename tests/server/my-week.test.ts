import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { getMyWeek } from "@/server/schedule/my-week";
import { createLesson } from "@/server/schedule/service";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL, makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));

const WEEK = "2031-05-12"; // Monday
const DAY = "2031-05-13";

let admin: Actor;
let w: World;
let ownLesson: number;
let otherGroupCourse: number;
let otherLesson: number;
let adminUserId: number;

beforeAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } });
  adminUserId = u.id;
  admin = { userId: u.id, role: "admin" };
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
       VALUES ($1, $2, $3, $4, 72) RETURNING id`,
      [w.otherTeacher.id, w.subject.id, w.otherGroup.id, w.period.id],
    );
    otherGroupCourse = rows[0].id;
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  ownLesson = (await createLesson(admin, { courseId: w.course.id, classroomId: w.classroom.id, date: DAY, pair: 0 })).id;
  otherLesson = (await createLesson(admin, { courseId: otherGroupCourse, classroomId: w.otherClassroom.id, date: DAY, pair: 1 })).id;
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    await c.query("DELETE FROM schedule WHERE id = ANY($1)", [[ownLesson, otherLesson]]);
    await c.query("DELETE FROM audit_logs WHERE table_name = 'schedule' AND record_id = ANY($1)", [[ownLesson, otherLesson]]);
    await c.query("DELETE FROM enrollments WHERE course_id = $1", [otherGroupCourse]);
    await c.query("DELETE FROM teacher_subjects WHERE id = $1", [otherGroupCourse]);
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

describe("getMyWeek", () => {
  it("teacher sees only own lessons", async () => {
    const my = await getMyWeek({ id: w.teacher.userId, role: "teacher" }, WEEK);
    expect(my.lessons?.map((l) => l.lessonId)).toEqual([ownLesson]);
  });

  it("student sees own group's lessons", async () => {
    const my = await getMyWeek({ id: w.students[0].userId, role: "student" }, WEEK);
    expect(my.lessons?.map((l) => l.lessonId)).toEqual([ownLesson]);
  });

  it("archived student sees no lessons, with a reason", async () => {
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("UPDATE students SET archived_at = now() WHERE id = $1", [w.students[2].id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const my = await getMyWeek({ id: w.students[2].userId, role: "student" }, WEEK);
    expect(my).toEqual({ lessons: null, reason: "archived" });
  });

  it("user without a card gets no schedule", async () => {
    expect(await getMyWeek({ id: adminUserId, role: "teacher" }, WEEK)).toEqual({ lessons: null, reason: "no_card" });
    expect(await getMyWeek({ id: adminUserId, role: "student" }, WEEK)).toEqual({ lessons: null, reason: "no_card" });
  });
});
