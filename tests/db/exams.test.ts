import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// The owner connection builds the world and shifts time; everything a user does runs under
// SET LOCAL ROLE su_app (session_user stays su_owner, which is trusted to pass app.user_id).
const appRole = (c: PoolClient) => c.query("SET LOCAL ROLE su_app");
const ownerRole = (c: PoolClient) => c.query("RESET ROLE");

function appTx(fn: (c: PoolClient, w: World) => Promise<void>) {
  return withTx(ownerPool, async (c) => {
    const w = await makeWorld(c);
    await appRole(c);
    await fn(c, w);
  });
}

type ExamOpts = {
  kind?: "test" | "exam";
  duration?: number;
  maxAttempts?: number | null;
  pass?: number;
  /** Intervals relative to now(), e.g. '1 hour' or '-1 hour'; null = no bound. */
  opensIn?: string | null;
  closesIn?: string | null;
  actor?: number;
  createdBy?: number;
};

/** Inserts an unpublished exam as the course teacher (or opts.actor). Exams are strict by default. */
async function makeExam(c: PoolClient, w: World, opts: ExamOpts = {}) {
  const actor = opts.actor ?? w.teacher.userId;
  const kind = opts.kind ?? "exam";
  const strict = kind === "exam";
  const pick = <K extends keyof ExamOpts>(k: K, dflt: ExamOpts[K]) => (k in opts ? opts[k] : dflt);
  await asActor(c, actor);
  const { rows } = await c.query(
    `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                        pass_percent, created_by)
     VALUES ($1, $2, 'Контрольная', now() + $3::interval, now() + $4::interval, $5, $6, $7, $8)
     RETURNING id`,
    [
      w.course.id,
      kind,
      pick("opensIn", strict ? "-1 hour" : null),
      pick("closesIn", strict ? "3 hours" : null),
      opts.duration ?? 30,
      pick("maxAttempts", strict ? 3 : null),
      opts.pass ?? 50,
      opts.createdBy ?? actor,
    ],
  );
  return rows[0].id as number;
}

type Question = { id: number; answers: number[]; correct: number[] };
type QuestionOpts = { type?: "single" | "multiple"; points?: number; answers?: boolean[] };

/** Adds a question with answers (true = correct), as the course teacher. */
async function addQuestion(c: PoolClient, w: World, examId: number, opts: QuestionOpts = {}): Promise<Question> {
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

async function publish(c: PoolClient, w: World, examId: number) {
  await asActor(c, w.teacher.userId);
  await c.query(`UPDATE exams SET published_at = now() WHERE id = $1`, [examId]);
}

/** Exam + questions (one default question) + publish (unless published: false). */
async function ready(
  c: PoolClient,
  w: World,
  opts: ExamOpts & { published?: boolean } = {},
  questions: QuestionOpts[] = [{}],
) {
  const exam = await makeExam(c, w, opts);
  const qs: Question[] = [];
  for (const q of questions) qs.push(await addQuestion(c, w, exam, q));
  if (opts.published !== false) await publish(c, w, exam);
  return { exam, qs };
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

/** Moves the attempt's deadline into the past as the owner (time cannot be faked in the DB). */
async function expire(c: PoolClient, resultId: number) {
  await ownerRole(c);
  await c.query(
    `UPDATE exam_results
        SET started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute'
      WHERE id = $1`,
    [resultId],
  );
  await appRole(c);
}

/** Runs a statement that must fail, inside a savepoint so the transaction goes on. */
async function rejects(c: PoolClient, run: () => Promise<unknown>, expected: RegExp | { code: string }) {
  await c.query("SAVEPOINT x");
  if (expected instanceof RegExp) await expect(run()).rejects.toThrow(expected);
  else await expect(run()).rejects.toMatchObject(expected);
  await c.query("ROLLBACK TO x");
}

describe("tests and exams engine", () => {
  test("start creates attempt with deadline = start + duration", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { duration: 45 });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      const r = await result(c, id);
      expect(r).toMatchObject({ status: "in_progress", attempt_no: 1, seconds: 45 * 60, score: null });
      const { rows } = await c.query(`SELECT student_id FROM exam_results WHERE id = $1`, [id]);
      expect(rows[0].student_id).toBe(s.id);
    });
  });

  test("deadline capped by closes_at", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { duration: 60, opensIn: "-1 hour", closesIn: "10 minutes" });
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
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      const first = await start(c, w.students[0].userId, exam);
      const second = await start(c, w.students[0].userId, exam);
      expect(second).toBe(first);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM exam_results WHERE exam_id = $1`, [exam]);
      expect(rows[0].n).toBe(1);
    });
  });

  test("attempt limit enforced", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { maxAttempts: 1 });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await finish(c, s.userId, id);
      await expect(start(c, s.userId, exam)).rejects.toThrow(/SU_EXAM_ATTEMPTS_EXCEEDED/);
    });
  });

  test("not open before opens_at", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { opensIn: "1 hour", closesIn: "2 hours" });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("not open after closes_at", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { opensIn: "-2 hours", closesIn: "-1 hour" });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("unpublished exam not startable", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { published: false });
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_EXAM_NOT_OPEN/);
    });
  });

  test("not enrolled student cannot start", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2`, [
        w.students[0].id,
        w.course.id,
      ]);
      await expect(start(c, w.students[0].userId, exam)).rejects.toThrow(/SU_NOT_ENROLLED/);
    });
  });

  test("only a student actor can start", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      await rejects(c, () => start(c, w.teacher.userId, exam), /SU_FORBIDDEN/);
      await c.query(`SELECT set_config('app.user_id', '', true)`);
      await expect(c.query(`SELECT sp_start_exam($1)`, [exam])).rejects.toThrow(/SU_NO_ACTOR/);
    });
  });

  test("multiple-choice partial selection earns its share of the points (0018)", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [multi, single],
      } = await ready(c, w, {}, [{ type: "multiple", points: 2, answers: [true, true, false] }, { points: 1 }]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, multi, [multi.correct[0]]);
      await choose(c, id, single, single.correct);
      // 2 × 1/2 + 1 = 2 из 3
      expect(await finish(c, s.userId, id)).toBe(66.67);
      expect(await result(c, id)).toMatchObject({ status: "finished", score: 66.67, passed: true });
    });
  });

  test("a wrong pick takes back a share, exact set scores full (0018)", async () => {
    await appTx(async (c, w) => {
      const multi: QuestionOpts = { type: "multiple", answers: [true, true, false] };
      const {
        exam,
        qs: [q1, q2],
      } = await ready(c, w, {}, [multi, multi]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.answers); // (2 − 1) / 2 = 0.5
      await choose(c, id, q2, q2.correct); // 1
      expect(await finish(c, s.userId, id)).toBe(75);
    });
  });

  test("wrong picks never take a question below zero (0018)", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q1, q2],
      } = await ready(c, w, {}, [{ type: "multiple", answers: [true, false, false] }, {}]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.answers); // 1 − 2 < 0 → 0
      await choose(c, id, q2, q2.correct);
      expect(await finish(c, s.userId, id)).toBe(50);
    });
  });

  test("v_attempt_question_scores shows each question's points, unanswered ones included (0018)", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [multi, single, skipped],
      } = await ready(c, w, {}, [
        { type: "multiple", points: 3, answers: [true, true, true, false] },
        { points: 2 },
        { points: 1 },
      ]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, multi, [multi.correct[0], multi.correct[1], multi.answers[3]]);
      await choose(c, id, single, [single.answers[1]]);
      const { rows } = await c.query(
        `SELECT question_id, position, points, correct_total, chosen_correct, chosen_wrong, answered,
                earned::float AS earned
           FROM v_attempt_question_scores WHERE result_id = $1 ORDER BY position`,
        [id],
      );
      expect(rows).toEqual([
        { question_id: multi.id, position: 1, points: 3, correct_total: 3, chosen_correct: 2, chosen_wrong: 1, answered: true, earned: 1 },
        { question_id: single.id, position: 2, points: 2, correct_total: 1, chosen_correct: 0, chosen_wrong: 1, answered: true, earned: 0 },
        { question_id: skipped.id, position: 3, points: 1, correct_total: 1, chosen_correct: 0, chosen_wrong: 0, answered: false, earned: 0 },
      ]);
      // итог попытки — та же сумма: 1 из 6
      expect(await finish(c, s.userId, id)).toBe(16.67);
    });
  });

  test("score 2 of 3 equal questions = 66.67", async () => {
    await appTx(async (c, w) => {
      const { exam, qs } = await ready(c, w, { kind: "test", pass: 60 }, [{}, {}, {}]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, qs[0], qs[0].correct);
      await choose(c, id, qs[1], qs[1].correct);
      await choose(c, id, qs[2], [qs[2].answers[1]]);
      expect(await finish(c, s.userId, id)).toBe(66.67);
      expect(await result(c, id)).toMatchObject({ status: "finished", score: 66.67, passed: true });
    });
  });

  test("publishing needs questions with a well-formed answer key", async () => {
    await appTx(async (c, w) => {
      const empty = await makeExam(c, w);
      await rejects(c, () => publish(c, w, empty), /SU_FORBIDDEN/);

      const noCorrect = await makeExam(c, w);
      await addQuestion(c, w, noCorrect, { type: "multiple", answers: [false, false] });
      await rejects(c, () => publish(c, w, noCorrect), /SU_FORBIDDEN/);

      const twoForSingle = await makeExam(c, w);
      await addQuestion(c, w, twoForSingle, { type: "single", answers: [true, true] });
      await rejects(c, () => publish(c, w, twoForSingle), /SU_FORBIDDEN/);

      await rejects(
        c,
        () =>
          c.query(
            `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, published_at, created_by)
             VALUES ($1, 'test', 'Сразу опубликован', 30, 50, now(), $2)`,
            [w.course.id, w.teacher.userId],
          ),
        /SU_FORBIDDEN/,
      );

      const ok = await makeExam(c, w);
      await addQuestion(c, w, ok, { type: "multiple", answers: [true, true, false] });
      await addQuestion(c, w, ok, { type: "single", answers: [false, true] });
      await publish(c, w, ok);
    });
  });

  test("answer after deadline rejected", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await expire(c, id);
      await asActor(c, s.userId);
      await expect(choose(c, id, q, q.correct)).rejects.toThrow(/SU_EXAM_CLOSED/);
    });
  });

  test("answer after finish rejected, deleting an answer too", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w, { kind: "test" }, [{ type: "multiple", answers: [true, true] }]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, [q.answers[0]]);
      await finish(c, s.userId, id);
      await rejects(c, () => choose(c, id, q, [q.answers[1]]), /SU_EXAM_CLOSED/);
      await expect(c.query(`DELETE FROM exam_result_answers WHERE result_id = $1`, [id])).rejects.toThrow(
        /SU_EXAM_CLOSED/,
      );
    });
  });

  test("single question takes one answer, foreign question rejected", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w);
      const {
        qs: [foreign],
      } = await ready(c, w);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, [q.answers[0]]);
      await rejects(c, () => choose(c, id, q, [q.answers[1]]), /SU_FORBIDDEN/);
      await expect(choose(c, id, foreign, foreign.correct)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("answering someone else's attempt rejected", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w);
      const id = await start(c, w.students[0].userId, exam);
      await asActor(c, w.students[1].userId);
      await expect(choose(c, id, q, q.correct)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("another student cannot finish someone's attempt", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      const id = await start(c, w.students[0].userId, exam);
      await expect(finish(c, w.students[1].userId, id)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("app role cannot write exam_results directly", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      const denied = { code: "42501" };
      await rejects(
        c,
        () =>
          c.query(
            `INSERT INTO exam_results (exam_id, student_id, attempt_no, deadline_at, status, score_percent, passed)
             VALUES ($1, $2, 9, now(), 'finished', 100, true)`,
            [exam, s.id],
          ),
        denied,
      );
      await rejects(c, () => c.query(`UPDATE exam_results SET score_percent = 100 WHERE id = $1`, [id]), denied);
      await rejects(c, () => c.query(`DELETE FROM exam_results WHERE id = $1`, [id]), denied);
    });
  });

  test("internal finalize is not callable by the app role", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      const id = await start(c, w.students[0].userId, exam);
      await expect(c.query(`SELECT fn_finalize_attempt($1, now())`, [id])).rejects.toMatchObject({
        code: "42501",
      });
    });
  });

  test("reader role cannot run the exam engine", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      await c.query("SET LOCAL ROLE su_reader");
      await asActor(c, w.students[0].userId);
      const denied = { code: "42501" };
      await rejects(c, () => c.query(`SELECT fn_close_expired_attempts()`), denied);
      await rejects(c, () => c.query(`SELECT sp_start_exam($1)`, [exam]), denied);
      await rejects(c, () => c.query(`SELECT sp_finish_attempt(1)`), denied);
    });
  });

  test("closes expired attempt and scores it", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q1],
      } = await ready(c, w, { kind: "test" }, [{}, {}]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.correct);
      await expire(c, id);
      await c.query(`SELECT set_config('app.user_id', '', true)`);
      const { rows } = await c.query(`SELECT fn_close_expired_attempts() AS n`);
      expect(rows[0].n).toBe(1);
      expect(await result(c, id)).toMatchObject({
        status: "expired",
        score: 50,
        passed: true,
        finished_at_deadline: true,
      });
    });
  });

  test("start lazily closes own expired attempt and opens a new one", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { kind: "test", maxAttempts: 2 });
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [big],
      } = await ready(c, w, { pass: 50 }, [{ points: 9 }, { points: 1 }]);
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q1],
      } = await ready(c, w, { pass: 60 }, [{}, {}]);
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q1, q1.correct);
      expect(await finish(c, s.userId, id)).toBe(50);
      expect((await finals(c, w, s.id)).map((g) => g.value)).toEqual([2]);
    });
  });

  test("better retry raises final grade, worse keeps it", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q6, q3],
      } = await ready(c, w, { pass: 50, maxAttempts: 3 }, [{ points: 6 }, { points: 3 }, { points: 1 }]);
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w, { pass: 50 });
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w, { kind: "test" });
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q6],
      } = await ready(c, w, { pass: 50 }, [{ points: 6 }, { points: 4 }]);
      const {
        exam: test,
        qs: [tq],
      } = await ready(c, w, { kind: "test" });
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
      await rejects(c, () => c.query(`UPDATE grades SET value = 5 WHERE id = $1`, [g.id]), /SU_FORBIDDEN/);
      await rejects(
        c,
        () => c.query(`UPDATE grades SET exam_result_id = NULL WHERE id = $1`, [g.id]),
        /SU_FORBIDDEN/,
      );
      const insertFinal = (student: number, value: number, resultId: number) =>
        c.query(
          `INSERT INTO grades (course_id, student_id, kind, value, exam_result_id, created_by)
           VALUES ($1, $2, 'final', $3, $4, $5)`,
          [w.course.id, student, value, resultId, w.teacher.userId],
        );
      // A test (kind=test) result cannot back a final grade, even with the "right" value.
      await rejects(c, () => insertFinal(s1.id, 5, t1), /SU_FORBIDDEN/);
      // Someone else's result cannot back this student's grade.
      await rejects(c, () => insertFinal(s1.id, 3, r0), /SU_FORBIDDEN/);
    });
  });

  test("an exam must have a window and an attempt limit", async () => {
    await appTx(async (c, w) => {
      await rejects(c, () => makeExam(c, w, { closesIn: null }), { code: "23514" });
      await rejects(c, () => makeExam(c, w, { opensIn: null }), { code: "23514" });
      await expect(makeExam(c, w, { maxAttempts: null })).rejects.toMatchObject({
        code: "23514",
        constraint: "exams_exam_strict_check",
      });
    });
  });

  test("a test may stay open-ended", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { kind: "test", opensIn: null, closesIn: null, maxAttempts: null });
      expect(await start(c, w.students[0].userId, exam)).toBeGreaterThan(0);
    });
  });

  test("exam with attempts: grading parameters, kind and deletion are locked", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, { pass: 50, maxAttempts: 3 });
      await start(c, w.students[0].userId, exam);
      await asActor(c, w.teacher.userId);
      const upd = (set: string) => () => c.query(`UPDATE exams SET ${set} WHERE id = $1`, [exam]);
      await rejects(c, upd("pass_percent = 95"), /SU_FORBIDDEN/);
      await rejects(c, upd("kind = 'test'"), /SU_FORBIDDEN/);
      await rejects(c, upd("duration_min = 5"), /SU_FORBIDDEN/);
      await rejects(c, upd("max_attempts = 1"), /SU_FORBIDDEN/);
      await rejects(c, () => c.query(`DELETE FROM exams WHERE id = $1`, [exam]), /SU_FORBIDDEN/);
      // Harmless edits stay allowed.
      await upd("title = 'Экзамен (пересдача)', closes_at = closes_at + interval '1 day', max_attempts = 4")();
    });
  });

  test("other teacher cannot create an exam for this course", async () => {
    await appTx(async (c, w) => {
      await expect(makeExam(c, w, { actor: w.otherTeacher.userId })).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
    });
  });

  test("exam author is the acting teacher", async () => {
    await appTx(async (c, w) => {
      await rejects(c, () => makeExam(c, w, { createdBy: w.adminUserId }), /SU_FORBIDDEN/);
      const exam = await makeExam(c, w, { actor: w.adminUserId, createdBy: w.teacher.userId });
      await asActor(c, w.teacher.userId);
      await expect(
        c.query(`UPDATE exams SET created_by = $2 WHERE id = $1`, [exam, w.otherTeacher.userId]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("course teacher deletes a question and an exam without attempts (cascade)", async () => {
    await appTx(async (c, w) => {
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
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w);
      await asActor(c, w.otherTeacher.userId);
      await rejects(
        c,
        () => c.query(`UPDATE questions SET points = 5 WHERE id = $1`, [q.id]),
        /SU_NOT_COURSE_TEACHER/,
      );
      await start(c, w.students[0].userId, exam);
      await asActor(c, w.teacher.userId);
      await rejects(
        c,
        () => c.query(`UPDATE answers SET is_correct = true WHERE id = $1`, [q.answers[1]]),
        /SU_FORBIDDEN/,
      );
      await expect(addQuestion(c, w, exam)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("unpublishing is refused once an attempt exists, allowed before (0014)", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w);
      await asActor(c, w.teacher.userId);
      await c.query(`UPDATE exams SET published_at = NULL WHERE id = $1`, [exam]);
      await publish(c, w, exam);
      await start(c, w.students[0].userId, exam);
      await asActor(c, w.teacher.userId);
      await rejects(
        c,
        () => c.query(`UPDATE exams SET published_at = NULL WHERE id = $1`, [exam]),
        /SU_FORBIDDEN: по этому тесту уже есть попытки — снять его с публикации нельзя/,
      );
    });
  });

  test("questions and answers of a published test are frozen until it is unpublished (0015)", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w);
      const frozen = /SU_FORBIDDEN: тест опубликован — чтобы изменить вопросы, снимите его с публикации/;
      await rejects(c, () => addQuestion(c, w, exam), frozen);
      await asActor(c, w.teacher.userId);
      await rejects(c, () => c.query(`UPDATE answers SET is_correct = true WHERE id = $1`, [q.answers[1]]), frozen);
      await rejects(c, () => c.query(`UPDATE questions SET points = 5 WHERE id = $1`, [q.id]), frozen);
      await rejects(c, () => c.query(`DELETE FROM answers WHERE id = $1`, [q.answers[0]]), frozen);
      await rejects(c, () => c.query(`DELETE FROM questions WHERE id = $1`, [q.id]), frozen);
      // The administrator is held to the same rule.
      await asActor(c, w.adminUserId);
      await rejects(c, () => c.query(`DELETE FROM questions WHERE id = $1`, [q.id]), frozen);

      // Unpublish → edit → publish again (the key is re-validated).
      await asActor(c, w.teacher.userId);
      await c.query(`UPDATE exams SET published_at = NULL WHERE id = $1`, [exam]);
      await addQuestion(c, w, exam);
      await asActor(c, w.teacher.userId);
      await c.query(`UPDATE answers SET is_correct = true WHERE id = $1`, [q.answers[1]]);
      await rejects(c, () => publish(c, w, exam), /SU_FORBIDDEN: нельзя опубликовать/);
      await asActor(c, w.teacher.userId);
      await c.query(`UPDATE answers SET is_correct = false WHERE id = $1`, [q.answers[0]]);
      await publish(c, w, exam);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM questions WHERE exam_id = $1`, [exam]);
      expect(rows[0].n).toBe(2);
    });
  });

  test("a published test without attempts is still deleted with its questions (cascade, 0015)", async () => {
    await appTx(async (c, w) => {
      const { exam } = await ready(c, w, {}, [{}, { type: "multiple", answers: [true, true, false] }]);
      await asActor(c, w.teacher.userId);
      await c.query(`DELETE FROM exams WHERE id = $1`, [exam]);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM questions WHERE exam_id = $1`, [exam]);
      expect(rows[0].n).toBe(0);
    });
  });
});

// ---------------------------------------------------------------- final review fix wave (C, X5)
/**
 * The deadline passes while the transaction is open: now() is still the transaction start
 * (before the deadline), only the wall clock is past it.
 */
async function deadlinePassesNow(c: PoolClient, resultId: number) {
  await ownerRole(c);
  await c.query("UPDATE exam_results SET deadline_at = clock_timestamp() WHERE id = $1", [resultId]);
  await c.query("SELECT pg_sleep(0.02)");
  const { rows } = await c.query(
    "SELECT now() < deadline_at AS tx_started_before FROM exam_results WHERE id = $1",
    [resultId],
  );
  expect(rows[0].tx_started_before).toBe(true);
  await appRole(c);
}

describe("deadline uses the wall clock (final review X5)", () => {
  test("an answer written after the deadline is rejected even if the transaction began before it", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w, { kind: "test" });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await deadlinePassesNow(c, id);
      await asActor(c, s.userId);
      await rejects(c, () => choose(c, id, q, q.correct), /SU_EXAM_CLOSED/);
    });
  });

  test("finishing after the deadline in such a transaction records 'expired'", async () => {
    await appTx(async (c, w) => {
      const {
        exam,
        qs: [q],
      } = await ready(c, w, { kind: "test" });
      const s = w.students[0];
      const id = await start(c, s.userId, exam);
      await choose(c, id, q, q.correct);
      await deadlinePassesNow(c, id);
      await finish(c, s.userId, id);
      expect(await result(c, id)).toMatchObject({ status: "expired", score: 100, finished_at_deadline: true });
    });
  });
});

describe("sp_copy_exam (0019)", () => {
  /** Ещё курс той же дисциплины и семестра в другой группе: у преподавателя w.teacher или у другого. */
  async function extraCourse(c: PoolClient, w: World, teacherId: number) {
    await ownerRole(c);
    const { rows } = await c.query(
      `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
       VALUES ($1, $2, $3, $4, 36) RETURNING id`,
      [teacherId, w.subject.id, w.otherGroup.id, w.period.id],
    );
    await appRole(c);
    return rows[0].id as number;
  }

  async function copy(c: PoolClient, userId: number, examId: number, courseIds: number[]) {
    await asActor(c, userId);
    const { rows } = await c.query(`SELECT sp_copy_exam($1, $2::int[]) AS ids`, [examId, courseIds]);
    return rows[0].ids as number[];
  }

  /** Тест без служебных полей, вопросы с ответами по порядку — для сравнения исходника и копии. */
  async function snapshot(c: PoolClient, examId: number) {
    const exam = await c.query(
      `SELECT kind, title, description, opens_at, closes_at, duration_min, max_attempts, pass_percent
         FROM exams WHERE id = $1`,
      [examId],
    );
    const questions = await c.query(
      `SELECT q.text, q.type, q.points, q.position,
              (SELECT json_agg(json_build_object('text', a.text, 'ok', a.is_correct, 'pos', a.position) ORDER BY a.position)
                 FROM answers a WHERE a.question_id = q.id) AS answers
         FROM questions q WHERE q.exam_id = $1 ORDER BY q.position`,
      [examId],
    );
    return { ...exam.rows[0], questions: questions.rows };
  }

  test("a draft is copied with its questions and answers, as a draft authored by the copier", async () => {
    await appTx(async (c, w) => {
      const target = await extraCourse(c, w, w.teacher.id);
      const { exam } = await ready(c, w, { kind: "test", published: false }, [
        { type: "multiple", points: 2, answers: [true, true, false] },
        { points: 1 },
      ]);
      const [copyId] = await copy(c, w.teacher.userId, exam, [target]);
      expect(await snapshot(c, copyId)).toEqual(await snapshot(c, exam));
      const { rows } = await c.query(`SELECT course_id, created_by, published_at FROM exams WHERE id = $1`, [copyId]);
      expect(rows[0]).toEqual({ course_id: target, created_by: w.teacher.userId, published_at: null });
    });
  });

  test("copies of a published test are published", async () => {
    await appTx(async (c, w) => {
      const target = await extraCourse(c, w, w.teacher.id);
      const { exam } = await ready(c, w, {}, [{}, {}]);
      const ids = await copy(c, w.teacher.userId, exam, [target]);
      expect(ids).toHaveLength(1);
      const { rows } = await c.query(`SELECT published_at IS NOT NULL AS published FROM exams WHERE id = $1`, [ids[0]]);
      expect(rows[0].published).toBe(true);
    });
  });

  test("a foreign course refuses the whole copy, nothing is created", async () => {
    await appTx(async (c, w) => {
      const own = await extraCourse(c, w, w.teacher.id);
      // курс другого преподавателя: другая дисциплина в группе исходника
      await ownerRole(c);
      const tag = `copy-${Date.now()}`;
      const subject = (
        await c.query(`INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 5, 72) RETURNING id`, [`Дисциплина ${tag}`, tag])
      ).rows[0].id;
      const foreign = (
        await c.query(
          `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours) VALUES ($1, $2, $3, $4, 36) RETURNING id`,
          [w.otherTeacher.id, subject, w.group.id, w.period.id],
        )
      ).rows[0].id;
      await appRole(c);
      const { exam } = await ready(c, w, { kind: "test", published: false });
      const count = async () => (await c.query(`SELECT count(*)::int AS n FROM exams WHERE course_id IN ($1, $2)`, [own, foreign])).rows[0].n;
      // свой курс копируется первым (меньший id), чужой обрывает всю операцию
      expect(own).toBeLessThan(foreign);
      await rejects(c, () => copy(c, w.teacher.userId, exam, [foreign, own]), /SU_NOT_COURSE_TEACHER/);
      expect(await count()).toBe(0);
    });
  });

  test("the source course itself, an empty list and someone else's test are refused", async () => {
    await appTx(async (c, w) => {
      const target = await extraCourse(c, w, w.teacher.id);
      const { exam } = await ready(c, w, { kind: "test", published: false });
      await rejects(c, () => copy(c, w.teacher.userId, exam, [w.course.id]), /SU_FORBIDDEN/);
      await rejects(c, () => copy(c, w.teacher.userId, exam, []), /SU_FORBIDDEN/);
      await rejects(c, () => copy(c, w.otherTeacher.userId, exam, [target]), /SU_NOT_COURSE_TEACHER/);
    });
  });
});
