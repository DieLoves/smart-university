import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, withTx } from "./client";
import { makeWorld, type World } from "./factory";

type ExamOpts = {
  kind?: "test" | "exam";
  duration?: number;
  maxAttempts?: number | null;
  pass?: number;
  /** Intervals relative to now(), e.g. '1 hour' or '-1 hour'; null = no bound. */
  opensIn?: string | null;
  closesIn?: string | null;
  published?: boolean;
  actor?: number;
};

/** Creates an exam as the course teacher (or opts.actor). */
async function makeExam(c: PoolClient, w: World, opts: ExamOpts = {}) {
  await asActor(c, opts.actor ?? w.teacher.userId);
  const { rows } = await c.query(
    `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                        pass_percent, published_at, created_by)
     VALUES ($1, $2, 'Контрольная', now() + $3::interval, now() + $4::interval, $5, $6, $7,
             CASE WHEN $8::boolean THEN now() END, $9)
     RETURNING id`,
    [
      w.course.id,
      opts.kind ?? "exam",
      opts.opensIn ?? null,
      opts.closesIn ?? null,
      opts.duration ?? 30,
      opts.maxAttempts === undefined ? null : opts.maxAttempts,
      opts.pass ?? 50,
      opts.published ?? true,
      w.teacher.userId,
    ],
  );
  return rows[0].id as number;
}

type Question = { id: number; answers: number[]; correct: number[] };

/** Adds a question with answers (true = correct), as the course teacher. */
async function addQuestion(
  c: PoolClient,
  w: World,
  examId: number,
  opts: { type?: "single" | "multiple"; points?: number; answers?: boolean[] } = {},
): Promise<Question> {
  await asActor(c, w.teacher.userId);
  const flags = opts.answers ?? [true, false];
  const q = await c.query(
    `INSERT INTO questions (exam_id, text, type, points, position)
     VALUES ($1, 'Вопрос', $2, $3, (SELECT count(*) + 1 FROM questions WHERE exam_id = $1))
     RETURNING id`,
    [examId, opts.type ?? "single", opts.points ?? 1],
  );
  const answers: number[] = [];
  const correct: number[] = [];
  for (const [i, ok] of flags.entries()) {
    const a = await c.query(
      `INSERT INTO answers (question_id, text, is_correct, position) VALUES ($1, 'Ответ', $2, $3)
       RETURNING id`,
      [q.rows[0].id, ok, i + 1],
    );
    answers.push(a.rows[0].id);
    if (ok) correct.push(a.rows[0].id);
  }
  return { id: q.rows[0].id, answers, correct };
}

async function start(c: PoolClient, userId: number, examId: number) {
  await asActor(c, userId);
  const { rows } = await c.query(`SELECT sp_start_exam($1) AS id`, [examId]);
  return rows[0].id as number;
}

async function choose(c: PoolClient, resultId: number, q: Question, answerIds: number[]) {
  for (const a of answerIds) {
    await c.query(
      `INSERT INTO exam_result_answers (result_id, question_id, answer_id) VALUES ($1, $2, $3)`,
      [resultId, q.id, a],
    );
  }
}

async function finish(c: PoolClient, userId: number, resultId: number) {
  await asActor(c, userId);
  const { rows } = await c.query(`SELECT sp_finish_attempt($1) AS score`, [resultId]);
  return Number(rows[0].score);
}

async function result(c: PoolClient, id: number) {
  const { rows } = await c.query(
    `SELECT status, score_percent::float AS score, passed, attempt_no,
            extract(epoch FROM deadline_at - started_at)::int AS seconds,
            finished_at = deadline_at AS finished_at_deadline
       FROM exam_results WHERE id = $1`,
    [id],
  );
  return rows[0];
}

async function finals(c: PoolClient, w: World, studentId: number) {
  const { rows } = await c.query(
    `SELECT id, value, exam_result_id, created_by FROM grades
      WHERE student_id = $1 AND course_id = $2 AND kind = 'final'`,
    [studentId, w.course.id],
  );
  return rows;
}

/** Moves the attempt's deadline into the past (time cannot be faked in the DB). */
async function expire(c: PoolClient, resultId: number) {
  await c.query(
    `UPDATE exam_results
        SET started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute'
      WHERE id = $1`,
    [resultId],
  );
}

describe("tests and exams engine", () => {
  test("start creates attempt with deadline = start + duration", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { duration: 45 });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      const r = await result(c, id);
      expect(r).toMatchObject({ status: "in_progress", attempt_no: 1, seconds: 45 * 60, score: null });
      const { rows } = await c.query(`SELECT student_id FROM exam_results WHERE id = $1`, [id]);
      expect(rows[0].student_id).toBe(s.id);
    });
  });

  test("deadline capped by closes_at", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { duration: 60, opensIn: "-1 hour", closesIn: "10 minutes" });
      const id = await start(c, w.students[0].userId, exam);
      const { rows } = await c.query(
        `SELECT r.deadline_at = e.closes_at AS capped
           FROM exam_results r JOIN exams e ON e.id = r.exam_id WHERE r.id = $1`,
        [id],
      );
      expect(rows[0].capped).toBe(true);
    });
  });

  test("resume returns same attempt", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const first = await start(c, w.students[0].userId, exam);
      const second = await start(c, w.students[0].userId, exam);
      expect(second).toBe(first);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM exam_results WHERE exam_id = $1`, [exam]);
      expect(rows[0].n).toBe(1);
    });
  });

  test("attempt limit enforced", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { maxAttempts: 1 });
      await addQuestion(c, w, exam);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await finish(c, s.userId, id);
      await expect(start(c, s.userId, exam)).rejects.toThrow(/SU_EXAM_ATTEMPTS_EXCEEDED/);
    });
  });

  test("not open before opens_at", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { opensIn: "1 hour", closesIn: "2 hours" });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("not open after closes_at", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { opensIn: "-2 hours", closesIn: "-1 hour" });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("unpublished exam not startable", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { published: false });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("not enrolled student cannot start", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2`, [
        w.students[0].id,
        w.course.id,
      ]);
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_NOT_ENROLLED/);
    });
  });

  test("only a student actor can start", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      await c.query("SAVEPOINT s");
      await expect(start(c, w.teacher.userId, exam)).rejects.toThrow(/SU_FORBIDDEN/);
      await c.query("ROLLBACK TO s");
      await c.query(`SELECT set_config('app.user_id', '', true)`);
      await expect(c.query(`SELECT sp_start_exam($1)`, [exam])).rejects.toThrow(/SU_NO_ACTOR/);
    });
  });

  test("multiple-choice partial selection scores zero for that question", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const multi = await addQuestion(c, w, exam, { type: "multiple", points: 2, answers: [true, true, false] });
      const single = await addQuestion(c, w, exam, { points: 1 });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, multi, [multi.correct[0]]);
      await choose(c, id, single, single.correct);
      expect(await finish(c, s.userId, id)).toBe(33.33);
      expect(await result(c, id)).toMatchObject({ status: "finished", score: 33.33, passed: false });
    });
  });

  test("multiple-choice with an extra wrong answer scores zero, exact set scores full", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const q1 = await addQuestion(c, w, exam, { type: "multiple", answers: [true, true, false] });
      const q2 = await addQuestion(c, w, exam, { type: "multiple", answers: [true, true, false] });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.answers);
      await choose(c, id, q2, q2.correct);
      expect(await finish(c, s.userId, id)).toBe(50);
    });
  });

  test("score 2 of 3 equal questions = 66.67", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test", pass: 60 });
      const qs = [await addQuestion(c, w, exam), await addQuestion(c, w, exam), await addQuestion(c, w, exam)];
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, qs[0], qs[0].correct);
      await choose(c, id, qs[1], qs[1].correct);
      await choose(c, id, qs[2], [qs[2].answers[1]]);
      expect(await finish(c, s.userId, id)).toBe(66.67);
      expect(await result(c, id)).toMatchObject({ status: "finished", score: 66.67, passed: true });
    });
  });

  test("exam with no questions scores 0", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test" });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      expect(await finish(c, s.userId, id)).toBe(0);
    });
  });

  test("answer after deadline rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const q = await addQuestion(c, w, exam);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await expire(c, id);
      await asActor(c, s.userId);
      await expect(choose(c, id, q, q.correct)).rejects.toThrow(/SU_EXAM_CLOSED/);
    });
  });

  test("answer after finish rejected, deleting an answer too", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test" });
      const q = await addQuestion(c, w, exam, { type: "multiple", answers: [true, true] });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, [q.answers[0]]);
      await finish(c, s.userId, id);
      await c.query("SAVEPOINT s");
      await expect(choose(c, id, q, [q.answers[1]])).rejects.toThrow(/SU_EXAM_CLOSED/);
      await c.query("ROLLBACK TO s");
      await expect(c.query(`DELETE FROM exam_result_answers WHERE result_id = $1`, [id])).rejects.toThrow(
        /SU_EXAM_CLOSED/,
      );
    });
  });

  test("single question takes one answer, foreign question rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const other = await makeExam(c, w);
      const q = await addQuestion(c, w, exam, { answers: [true, false] });
      const foreign = await addQuestion(c, w, other);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, [q.answers[0]]);
      await c.query("SAVEPOINT s");
      await expect(choose(c, id, q, [q.answers[1]])).rejects.toThrow(/SU_FORBIDDEN/);
      await c.query("ROLLBACK TO s");
      await expect(choose(c, id, foreign, foreign.correct)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("answering someone else's attempt rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const q = await addQuestion(c, w, exam);
      const id = await start(c, w.students[0].userId, exam);
      await asActor(c, w.students[1].userId);
      await expect(choose(c, id, q, q.correct)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("another student cannot finish someone's attempt", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      await addQuestion(c, w, exam);
      const id = await start(c, w.students[0].userId, exam);
      await expect(finish(c, w.students[1].userId, id)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("internal finalize is not callable by the app role", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const id = await start(c, w.students[0].userId, exam);
      await expect(c.query(`SELECT fn_finalize_attempt($1, now())`, [id])).rejects.toThrow(
        /permission denied/,
      );
    });
  });

  test("closes expired attempt and scores it", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test" });
      const q1 = await addQuestion(c, w, exam);
      await addQuestion(c, w, exam);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.correct);
      await expire(c, id);
      await c.query(`SELECT set_config('app.user_id', '', true)`);
      const { rows } = await c.query(`SELECT fn_close_expired_attempts() AS n`);
      expect(rows[0].n).toBeGreaterThanOrEqual(1);
      expect(await result(c, id)).toMatchObject({
        status: "expired",
        score: 50,
        passed: true,
        finished_at_deadline: true,
      });
    });
  });

  test("start lazily closes own expired attempt and opens a new one", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test", maxAttempts: 2 });
      await addQuestion(c, w, exam);
      const s = w.students[0];
      const first = await start(c, s.userId, exam);
      await expire(c, first);
      const second = await start(c, s.userId, exam);
      expect(second).not.toBe(first);
      expect(await result(c, first)).toMatchObject({ status: "expired", score: 0 });
      expect(await result(c, second)).toMatchObject({ status: "in_progress", attempt_no: 2 });
    });
  });

  test("exam writes final grade 5 for 90%", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { pass: 50 });
      const big = await addQuestion(c, w, exam, { points: 9 });
      await addQuestion(c, w, exam, { points: 1 });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, big, big.correct);
      expect(await finish(c, s.userId, id)).toBe(90);
      expect(await finals(c, w, s.id)).toEqual([
        { id: expect.any(Number), value: 5, exam_result_id: id, created_by: w.teacher.userId },
      ]);
    });
  });

  test("failed exam writes final grade 2", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { pass: 60 });
      const q1 = await addQuestion(c, w, exam);
      await addQuestion(c, w, exam);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.correct);
      expect(await finish(c, s.userId, id)).toBe(50);
      expect((await finals(c, w, s.id)).map((g) => g.value)).toEqual([2]);
    });
  });

  test("better retry raises final grade, worse keeps it", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { pass: 50 });
      const q6 = await addQuestion(c, w, exam, { points: 6 });
      const q3 = await addQuestion(c, w, exam, { points: 3 });
      await addQuestion(c, w, exam, { points: 1 });
      const s = w.students[0];

      const a1 = await start(c, s.userId, exam);
      await choose(c, a1, q6, q6.correct);
      expect(await finish(c, s.userId, a1)).toBe(60);
      expect(await finals(c, w, s.id)).toMatchObject([{ value: 3, exam_result_id: a1 }]);

      const a2 = await start(c, s.userId, exam);
      await choose(c, a2, q6, q6.correct);
      await choose(c, a2, q3, q3.correct);
      expect(await finish(c, s.userId, a2)).toBe(90);
      expect(await finals(c, w, s.id)).toMatchObject([{ value: 5, exam_result_id: a2 }]);

      const a3 = await start(c, s.userId, exam);
      expect(await finish(c, s.userId, a3)).toBe(0);
      expect(await finals(c, w, s.id)).toMatchObject([{ value: 5, exam_result_id: a2 }]);
    });
  });

  test("manual final grade is replaced only by a higher exam grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { pass: 50 });
      const q = await addQuestion(c, w, exam);
      const [s0, s1] = w.students;
      await asActor(c, w.teacher.userId);
      await c.query(
        `INSERT INTO grades (course_id, student_id, kind, value, created_by)
         VALUES ($1, $2, 'final', 3, $4), ($1, $3, 'final', 4, $4)`,
        [w.course.id, s0.id, s1.id, w.teacher.userId],
      );
      const r0 = await start(c, s0.userId, exam);
      await choose(c, r0, q, q.correct);
      await finish(c, s0.userId, r0);
      expect(await finals(c, w, s0.id)).toMatchObject([{ value: 5, exam_result_id: r0 }]);

      const r1 = await start(c, s1.userId, exam);
      await finish(c, s1.userId, r1);
      expect(await finals(c, w, s1.id)).toMatchObject([{ value: 4, exam_result_id: null }]);
    });
  });

  test("test (kind=test) writes no grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { kind: "test" });
      const q = await addQuestion(c, w, exam);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, q.correct);
      expect(await finish(c, s.userId, id)).toBe(100);
      const { rows } = await c.query(
        `SELECT count(*)::int AS n FROM grades WHERE student_id = $1 AND course_id = $2`,
        [s.id, w.course.id],
      );
      expect(rows[0].n).toBe(0);
    });
  });

  test("forged exam grade value rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w, { pass: 50 });
      const q6 = await addQuestion(c, w, exam, { points: 6 });
      await addQuestion(c, w, exam, { points: 4 });
      const test = await makeExam(c, w, { kind: "test" });
      const tq = await addQuestion(c, w, test);
      const [s0, s1] = w.students;

      const r0 = await start(c, s0.userId, exam);
      await choose(c, r0, q6, q6.correct);
      await finish(c, s0.userId, r0);
      const [g] = await finals(c, w, s0.id);
      expect(g.value).toBe(3);

      const t1 = await start(c, s1.userId, test);
      await choose(c, t1, tq, tq.correct);
      await finish(c, s1.userId, t1);

      await asActor(c, w.teacher.userId);
      await c.query("SAVEPOINT s");
      await expect(c.query(`UPDATE grades SET value = 5 WHERE id = $1`, [g.id])).rejects.toThrow(
        /SU_FORBIDDEN/,
      );
      await c.query("ROLLBACK TO s");
      await expect(c.query(`UPDATE grades SET exam_result_id = NULL WHERE id = $1`, [g.id])).rejects.toThrow(
        /SU_FORBIDDEN/,
      );
      await c.query("ROLLBACK TO s");
      // A test (kind=test) result cannot back a final grade, even with the "right" value.
      await expect(
        c.query(
          `INSERT INTO grades (course_id, student_id, kind, value, exam_result_id, created_by)
           VALUES ($1, $2, 'final', 5, $3, $4)`,
          [w.course.id, s1.id, t1, w.teacher.userId],
        ),
      ).rejects.toThrow(/SU_FORBIDDEN/);
      await c.query("ROLLBACK TO s");
      // Someone else's result cannot back this student's grade.
      await expect(
        c.query(
          `INSERT INTO grades (course_id, student_id, kind, value, exam_result_id, created_by)
           VALUES ($1, $2, 'final', 3, $3, $4)`,
          [w.course.id, s1.id, r0, w.teacher.userId],
        ),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("other teacher cannot create an exam for this course", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await expect(makeExam(c, w, { actor: w.otherTeacher.userId })).rejects.toThrow(
        /SU_NOT_COURSE_TEACHER/,
      );
    });
  });

  test("course teacher deletes a question and an exam without attempts (cascade)", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const q1 = await addQuestion(c, w, exam);
      await addQuestion(c, w, exam);
      await asActor(c, w.teacher.userId);
      await c.query(`DELETE FROM questions WHERE id = $1`, [q1.id]);
      await c.query(`DELETE FROM exams WHERE id = $1`, [exam]);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM questions WHERE exam_id = $1`, [exam]);
      expect(rows[0].n).toBe(0);
    });
  });

  test("other teacher cannot edit questions; nobody edits them after attempts", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const exam = await makeExam(c, w);
      const q = await addQuestion(c, w, exam);
      await asActor(c, w.otherTeacher.userId);
      await c.query("SAVEPOINT s");
      await expect(c.query(`UPDATE questions SET points = 5 WHERE id = $1`, [q.id])).rejects.toThrow(
        /SU_NOT_COURSE_TEACHER/,
      );
      await c.query("ROLLBACK TO s");
      await start(c, w.students[0].userId, exam);
      await asActor(c, w.teacher.userId);
      await c.query("SAVEPOINT t");
      await expect(c.query(`UPDATE answers SET is_correct = true WHERE id = $1`, [q.answers[1]])).rejects.toThrow(
        /SU_FORBIDDEN/,
      );
      await c.query("ROLLBACK TO t");
      await expect(addQuestion(c, w, exam)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });
});
