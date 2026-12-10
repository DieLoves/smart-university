import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { getStudentDashboard } from "@/server/dashboards";
import { getMyGrades } from "@/server/student-grades";
import { addDays } from "@/lib/week";
import { pairRange } from "@/lib/pairs";
import { localDateOf } from "@/lib/zoned-time";
import { ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));

// The app reads through su_app, so fixtures are committed; guards are off (replica) while seeding.
let w: World;
const lessonIds: number[] = [];
let examId: number;
const today = localDateOf(new Date());

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    await c.query("SET LOCAL session_replication_role = replica");
    const lesson = async (date: string, pair: number) => {
      const { startsAt, endsAt } = pairRange(date, pair);
      const r = await c.query<{ id: number }>(
        `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id`,
        [w.course.id, w.classroom.id, startsAt, endsAt],
      );
      lessonIds.push(r.rows[0].id);
      return r.rows[0].id;
    };
    // Two past lessons (for grades and attendance), one today, one tomorrow.
    const old1 = await lesson(addDays(today, -10), 0);
    const old2 = await lesson(addDays(today, -9), 0);
    const old3 = await lesson(addDays(today, -8), 0);
    const old4 = await lesson(addDays(today, -7), 0);
    await lesson(today, 1);
    await lesson(addDays(today, 1), 2);

    const s = w.students[0].id;
    const grade = (lessonId: number | null, kind: string, value: number, comment: string | null, at: string) =>
      c.query(
        `INSERT INTO grades (course_id, student_id, lesson_id, kind, value, comment, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [w.course.id, s, lessonId, kind, value, comment, w.teacher.userId, at],
      );
    await grade(old1, "current", 4, "Хорошо", new Date().toISOString());
    await grade(old2, "current", 5, null, new Date().toISOString());
    await grade(null, "control", 3, "Контрольная", new Date(Date.now() - 86_400_000).toISOString());
    const att = (lessonId: number, status: string) =>
      c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, $3)`, [lessonId, s, status]);
    await att(old1, "present");
    await att(old2, "absent");
    await att(old3, "excused");
    await att(old4, "excused");

    const exam = await c.query<{ id: number }>(
      `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts, pass_percent,
                          created_by, published_at)
       VALUES ($1, 'exam', 'Открытый тест', now() - interval '1 hour', now() + interval '1 day', 30, 3, 50, $2, now())
       RETURNING id`,
      [w.course.id, w.teacher.userId],
    );
    examId = exam.rows[0].id;
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    await c.query("DELETE FROM exams WHERE id = $1", [examId]);
    await removeWorlds(c, [w]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

describe("getMyGrades", () => {
  it("grades grouped by course, newest first", async () => {
    const my = await getMyGrades(w.students[0].userId);
    expect(my?.periodId).toBe(w.period.id);
    expect(my?.courses).toHaveLength(1);
    const course = my!.courses[0];
    expect(course.courseId).toBe(w.course.id);
    expect(course.teacher).toContain("Учитель-teacher");
    // Control grade (created yesterday) comes before lesson grades dated 9-10 days ago; those go newest first.
    expect(course.grades.map((g) => [g.kind, g.value, g.comment])).toEqual([
      ["control", 3, "Контрольная"],
      ["current", 5, null],
      ["current", 4, "Хорошо"],
    ]);
    expect(course.avg).toBe(4);
    expect(course.final).toBeNull();
    expect(course.absences).toEqual({ absent: 1, late: 0, excused: 2 });
    expect(course.debts).toEqual([]);
    expect(my!.periods.map((p) => p.id)).toContain(w.period.id);
  });

  it("excused not in attendance denominator", async () => {
    const my = await getMyGrades(w.students[0].userId);
    const { rows } = await ownerPool.query<{ p: number }>(
      "SELECT fn_attendance_percent($1, $2)::float8 AS p",
      [w.students[0].id, w.course.id],
    );
    // present 1, absent 1, excused 2 → 50 %, not 25 %.
    expect(rows[0].p).toBe(50);
    expect(my!.courses[0].attendancePercent).toBe(rows[0].p);
  });

  it("student without grades still lists the course", async () => {
    const my = await getMyGrades(w.students[1].userId);
    expect(my!.courses[0]).toMatchObject({ grades: [], avg: null, attendancePercent: null, final: null });
  });

  it("an unknown period falls back to the current one", async () => {
    const my = await getMyGrades(w.students[0].userId, 2_000_000_000);
    expect(my?.periodId).toBe(w.period.id);
  });

  it("archived or unlinked student → null", async () => {
    expect(await getMyGrades(w.adminUserId)).toBeNull();
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("UPDATE students SET archived_at = now() WHERE id = $1", [w.students[2].id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await getMyGrades(w.students[2].userId)).toBeNull();
  });
});

describe("getStudentDashboard (F06)", () => {
  it("dashboard lists today's lessons and open exams", async () => {
    const d = await getStudentDashboard(w.students[0].userId);
    expect(d!.lessons.map((l) => l.day)).toEqual(["today", "tomorrow"]);
    expect(d!.lessons[0]).toMatchObject({ subject: expect.stringContaining("Дисциплина"), classroom: expect.stringContaining("R-") });
    expect(d!.exams.map((e) => e.title)).toEqual(["Открытый тест"]);
    expect(d!.exams[0].canStart).toBe(true);
  });
});
