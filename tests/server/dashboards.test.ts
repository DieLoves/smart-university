import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { getStudentDashboard } from "@/server/dashboards";
import { asActor, ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

// dashboards.ts is server-only; in Vitest the marker module just needs to load.
vi.mock("server-only", () => ({}));

// The app reads through its own su_app connection, so the fixtures are committed.
let w: World;
let attemptId: number;

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    await asActor(c, w.teacher.userId);
    const exam = await c.query<{ id: number }>(
      `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                          pass_percent, created_by)
       VALUES ($1, 'exam', 'Брошенный экзамен', now() - interval '3 hours', now() + interval '3 hours',
               30, 3, 50, $2) RETURNING id`,
      [w.course.id, w.teacher.userId],
    );
    const q = await c.query<{ id: number }>(
      `INSERT INTO questions (exam_id, text, type, points, position) VALUES ($1, 'Q', 'single', 1, 1) RETURNING id`,
      [exam.rows[0].id],
    );
    const a = await c.query<{ id: number }>(
      `INSERT INTO answers (question_id, text, is_correct, position)
       VALUES ($1, 'A', true, 1), ($1, 'B', false, 2) RETURNING id`,
      [q.rows[0].id],
    );
    await c.query("UPDATE exams SET published_at = now() WHERE id = $1", [exam.rows[0].id]);
    const r = await c.query<{ id: number }>(
      `INSERT INTO exam_results (exam_id, student_id, attempt_no, started_at, deadline_at)
       VALUES ($1, $2, 1, now(), now() + interval '30 minutes') RETURNING id`,
      [exam.rows[0].id, w.students[0].id],
    );
    attemptId = r.rows[0].id;
    // The student answers correctly and closes the tab; then the deadline passes.
    await asActor(c, w.students[0].userId);
    await c.query(`INSERT INTO exam_result_answers (result_id, question_id, answer_id) VALUES ($1, $2, $3)`, [
      attemptId,
      q.rows[0].id,
      a.rows[0].id,
    ]);
    await c.query(
      `UPDATE exam_results SET started_at = now() - interval '2 hours', deadline_at = now() - interval '90 minutes'
        WHERE id = $1`,
      [attemptId],
    );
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
    await c.query("DELETE FROM exam_result_answers WHERE result_id = $1", [attemptId]);
    await c.query("DELETE FROM exam_results WHERE id = $1", [attemptId]);
    await c.query(
      `DELETE FROM answers WHERE question_id IN
         (SELECT q.id FROM questions q JOIN exams e ON e.id = q.exam_id WHERE e.course_id = $1)`,
      [w.course.id],
    );
    await c.query("DELETE FROM questions WHERE exam_id IN (SELECT id FROM exams WHERE course_id = $1)", [
      w.course.id,
    ]);
    await c.query("DELETE FROM exams WHERE course_id = $1", [w.course.id]);
    await removeWorlds(c, [w]);
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

describe("student dashboard (final review X9)", () => {
  it("closes the student's expired attempt before reading GPA and debts", async () => {
    const d = await getStudentDashboard(w.students[0].userId);
    // 100 % → final grade 5, written by the sweep at the attempt's deadline.
    expect(d?.gpa).toBe(5);
    expect(d?.debts).toEqual([]);
    const { rows } = await ownerPool.query("SELECT status FROM exam_results WHERE id = $1", [attemptId]);
    expect(rows[0].status).toBe("expired");
  });
});
