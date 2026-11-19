import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { appPool, asActor, loginPool, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// Real separate logins, not SET ROLE: under SET ROLE session_user stays su_owner, which
// fn_current_actor() trusts, so a spoofing test would prove nothing. Other connections cannot
// see uncommitted rows, so the fixtures are committed here and removed in afterAll.
const teacherPool = loginPool("t_demo1", "SU_T_DEMO1_PASSWORD");
const teacher2Pool = loginPool("t_demo2", "SU_T_DEMO2_PASSWORD");
const readerPool = loginPool("su_reader", "SU_READER_PASSWORD");
const adminPool = loginPool("su_admin", "SU_ADMIN_PASSWORD");

/** World whose course teacher logs in as t_demo1. */
let own: World;
/** Another world whose course teacher logs in as t_demo2. */
let other: World;
/** A lesson of own.course. */
let lessonId: number;

const denied = { code: "42501" };

async function committed<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

/** Expects fn to fail with message `re` and keeps the transaction usable (savepoint). */
async function failsWith(c: PoolClient, re: RegExp, fn: () => Promise<unknown>) {
  await c.query("SAVEPOINT s");
  await expect(fn()).rejects.toThrow(re);
  await c.query("ROLLBACK TO SAVEPOINT s");
}

async function addGrade(c: PoolClient, w: World, createdBy: number) {
  const { rows } = await c.query<{ id: number }>(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by)
     VALUES ($1, $2, 'current', 5, $3) RETURNING id`,
    [w.course.id, w.students[0].id, createdBy],
  );
  return rows[0].id;
}

/** Removes everything the worlds left behind (owner, triggers off: no guards, no audit). */
async function cleanup(worlds: World[]) {
  await committed(ownerPool, async (c) => {
    await c.query("SET LOCAL session_replication_role = replica");
    const courses = worlds.map((w) => w.course.id);
    const students = worlds.flatMap((w) => w.students.map((s) => s.id));
    const teachers = worlds.flatMap((w) => [w.teacher.id, w.otherTeacher.id]);
    const users = worlds.flatMap((w) => [
      w.adminUserId,
      w.teacher.userId,
      w.otherTeacher.userId,
      ...w.students.map((s) => s.userId),
    ]);
    const groups = worlds.flatMap((w) => [w.group.id, w.otherGroup.id]);
    const ids = async (sql: string, params: unknown[]) =>
      (await c.query<{ id: number }>(sql, params)).rows.map((r) => r.id);

    const lessons = await ids("SELECT id FROM schedule WHERE course_id = ANY($1)", [courses]);
    const grades = await ids("SELECT id FROM grades WHERE course_id = ANY($1)", [courses]);
    const enrollments = await ids(
      "SELECT id FROM enrollments WHERE course_id = ANY($1) OR student_id = ANY($2)",
      [courses, students],
    );
    const { rows: tree } = await c.query<{ specialties: number[]; faculties: number[] }>(
      `SELECT array_agg(DISTINCT sp.id) AS specialties, array_agg(DISTINCT sp.faculty_id) AS faculties
         FROM groups g JOIN specialties sp ON sp.id = g.specialty_id
        WHERE g.id = ANY($1)`,
      [groups],
    );

    await c.query(
      `DELETE FROM audit_logs a
        USING (VALUES ('users', $1::int[]), ('students', $2::int[]), ('teachers', $3::int[]),
                      ('teacher_subjects', $4::int[]), ('enrollments', $5::int[]),
                      ('schedule', $6::int[]), ('grades', $7::int[])) v(t, ids)
        WHERE a.table_name = v.t AND a.record_id = ANY(v.ids)`,
      [users, students, teachers, courses, enrollments, lessons, grades],
    );
    await c.query("DELETE FROM attendance WHERE lesson_id = ANY($1)", [lessons]);
    await c.query("DELETE FROM grade_history WHERE course_id = ANY($1)", [courses]);
    await c.query("DELETE FROM grades WHERE id = ANY($1)", [grades]);
    await c.query("DELETE FROM schedule WHERE id = ANY($1)", [lessons]);
    await c.query("DELETE FROM enrollments WHERE id = ANY($1)", [enrollments]);
    await c.query("DELETE FROM teacher_subjects WHERE id = ANY($1)", [courses]);
    await c.query("DELETE FROM student_status_history WHERE student_id = ANY($1)", [students]);
    await c.query(
      "DELETE FROM notifications WHERE recipient_user_id = ANY($1) OR sender_user_id = ANY($1)",
      [users],
    );
    await c.query("DELETE FROM students WHERE id = ANY($1)", [students]);
    await c.query("DELETE FROM teachers WHERE id = ANY($1)", [teachers]);
    await c.query("DELETE FROM groups WHERE id = ANY($1)", [groups]);
    await c.query("DELETE FROM specialties WHERE id = ANY($1)", [tree[0].specialties]);
    await c.query("DELETE FROM faculties WHERE id = ANY($1)", [tree[0].faculties]);
    await c.query("DELETE FROM subjects WHERE id = ANY($1)", [worlds.map((w) => w.subject.id)]);
    await c.query("DELETE FROM classrooms WHERE id = ANY($1)", [
      worlds.flatMap((w) => [w.classroom.id, w.otherClassroom.id]),
    ]);
    await c.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  });
}

beforeAll(async () => {
  await committed(ownerPool, async (c) => {
    own = await makeWorld(c);
    other = await makeWorld(c);
    await c.query("UPDATE teachers SET db_login = 't_demo1' WHERE id = $1", [own.teacher.id]);
    await c.query("UPDATE teachers SET db_login = 't_demo2' WHERE id = $1", [other.teacher.id]);
    await asActor(c, own.adminUserId);
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
       VALUES ($1, $2, now() + interval '400 days', now() + interval '400 days 1 hour')
       RETURNING id`,
      [own.course.id, own.classroom.id],
    );
    lessonId = rows[0].id;
  });
});

afterAll(async () => {
  try {
    if (own && other) await cleanup([own, other]);
  } finally {
    await Promise.all([teacherPool.end(), teacher2Pool.end(), readerPool.end(), adminPool.end()]);
  }
});

describe("teacher login t_demo1 (member of su_teacher)", () => {
  test("su_teacher login cannot delete students", () =>
    withTx(teacherPool, async (c) => {
      const { rows } = await c.query(
        "SELECT session_user::text AS login, pg_has_role('su_teacher', 'MEMBER') AS teacher",
      );
      expect(rows[0]).toEqual({ login: "t_demo1", teacher: true });
      await expect(
        c.query("DELETE FROM students WHERE id = $1", [own.students[0].id]),
      ).rejects.toMatchObject(denied);
    }));

  test("t_demo1 grades own course", () =>
    withTx(teacherPool, async (c) => {
      const id = await addGrade(c, own, own.teacher.userId);
      expect(id).toBeGreaterThan(0);
      await c.query("UPDATE grades SET value = 4, comment = 'исправлено' WHERE id = $1", [id]);
    }));

  test("t_demo1 cannot grade other course even with spoofed app.user_id", async () => {
    for (const spoofed of [other.adminUserId, other.teacher.userId]) {
      await withTx(teacherPool, async (c) => {
        await asActor(c, spoofed);
        await expect(addGrade(c, other, spoofed)).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
      });
    }
  });

  test("t_demo1 can insert attendance for own course", () =>
    withTx(teacherPool, async (c) => {
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')
         RETURNING id`,
        [lessonId, own.students[0].id],
      );
      await c.query("UPDATE attendance SET status = 'late' WHERE id = $1", [rows[0].id]);
    }));

  test("t_demo1 writes exams, questions, answers and notifications of own course", () =>
    withTx(teacherPool, async (c) => {
      const exam = await c.query<{ id: number }>(
        `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, created_by)
         VALUES ($1, 'test', 'Самопроверка', 20, 50, $2) RETURNING id`,
        [own.course.id, own.teacher.userId],
      );
      const examId = exam.rows[0].id;
      await c.query("UPDATE exams SET title = 'Самопроверка 1' WHERE id = $1", [examId]);
      const q = await c.query<{ id: number }>(
        `INSERT INTO questions (exam_id, text, type, points, position)
         VALUES ($1, 'Вопрос', 'single', 1, 1) RETURNING id`,
        [examId],
      );
      const a = await c.query<{ id: number }>(
        `INSERT INTO answers (question_id, text, is_correct, position)
         VALUES ($1, 'Ответ', true, 1), ($1, 'Лишний', false, 2) RETURNING id`,
        [q.rows[0].id],
      );
      await c.query("UPDATE answers SET text = 'Верный ответ' WHERE id = $1", [a.rows[0].id]);
      await c.query("DELETE FROM answers WHERE id = $1", [a.rows[1].id]);
      await c.query(
        `INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body)
         VALUES ($1, $2, 'message', 'Тест', 'Откройте самопроверку')`,
        [own.students[0].userId, own.teacher.userId],
      );
    }));

  test("t_demo1 cannot read users/sessions/audit_logs", async () => {
    for (const table of ["users", "sessions", "password_resets", "login_history", "audit_logs"]) {
      await expect(teacherPool.query(`SELECT 1 FROM ${table} LIMIT 1`)).rejects.toMatchObject(
        denied,
      );
    }
  });

  test("t_demo1 can read reporting views", async () => {
    const { rows } = await teacherPool.query(
      "SELECT * FROM v_student_performance WHERE student_id = ANY($1)",
      [own.students.map((s) => s.id)],
    );
    expect(rows).toHaveLength(3);
  });

  test("audit_logs.db_user = 't_demo1' for his grade", async () => {
    // Even a spoofed app.user_id is ignored: the actor is the teacher behind the login.
    const id = await committed(teacherPool, async (c) => {
      await asActor(c, own.adminUserId);
      return addGrade(c, own, own.teacher.userId);
    });
    const { rows } = await ownerPool.query(
      `SELECT db_user, actor_user_id FROM audit_logs
        WHERE table_name = 'grades' AND operation = 'INSERT' AND record_id = $1`,
      [id],
    );
    expect(rows).toEqual([{ db_user: "t_demo1", actor_user_id: own.teacher.userId }]);
    const history = await ownerPool.query(
      "SELECT changed_by FROM grade_history WHERE grade_id = $1 AND operation = 'INSERT'",
      [id],
    );
    expect(history.rows).toEqual([{ changed_by: own.teacher.userId }]);
  });
});

describe("read-only login su_reader", () => {
  test("su_reader can select views but not tables", async () => {
    const { rows: views } = await ownerPool.query<{ viewname: string }>(
      `SELECT viewname FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\\_%'
        ORDER BY viewname`,
    );
    expect(views.length).toBeGreaterThanOrEqual(5);
    for (const { viewname } of views) {
      await readerPool.query(`SELECT * FROM ${viewname}`);
    }
    const perf = await readerPool.query(
      "SELECT * FROM v_student_performance WHERE student_id = ANY($1)",
      [own.students.map((s) => s.id)],
    );
    expect(perf.rows).toHaveLength(3);

    for (const table of ["students", "grades", "users", "audit_logs"]) {
      await expect(readerPool.query(`SELECT 1 FROM ${table} LIMIT 1`)).rejects.toMatchObject(
        denied,
      );
    }
  });

  test("su_reader cannot execute sp_start_exam", async () => {
    await expect(readerPool.query("SELECT sp_start_exam(1)")).rejects.toMatchObject(denied);
  });
});

describe("administrator login su_admin", () => {
  test("su_admin cannot archive without a trusted actor; su_app with admin actor can", async () => {
    const student = own.students[1].id;
    await withTx(adminPool, async (c) => {
      await expect(c.query("CALL sp_archive_student($1)", [student])).rejects.toThrow(
        /SU_NO_ACTOR/,
      );
    });
    await withTx(adminPool, async (c) => {
      await asActor(c, own.adminUserId);
      await expect(c.query("CALL sp_archive_student($1)", [student])).rejects.toThrow(
        /SU_NO_ACTOR/,
      );
    });
    await withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      await c.query("CALL sp_archive_student($1)", [student]);
      const { rows } = await c.query("SELECT archived_at FROM students WHERE id = $1", [student]);
      expect(rows[0].archived_at).not.toBeNull();
    });
  });
});

describe("routine EXECUTE privileges", () => {
  const executable = async (role: string) =>
    (
      await ownerPool.query<{ routine: string }>(
        `SELECT p.proname AS routine
           FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege($1, p.oid, 'EXECUTE')
          ORDER BY 1`,
        [role],
      )
    ).rows.map((r) => r.routine);

  test("no routine in schema public is executable by PUBLIC", async () => {
    expect(await executable("public")).toEqual([]);
  });

  test("each role executes only its own routines", async () => {
    const viewHelpers = ["fn_attendance_percent", "fn_course_avg", "fn_student_gpa"];
    expect(await executable("su_reader")).toEqual(viewHelpers);
    expect(await executable("su_teacher")).toEqual(viewHelpers);
    expect(await executable("t_demo1")).toEqual(viewHelpers);
    expect(await executable("su_admin")).toEqual([
      "sp_archive_student",
      "sp_restore_student",
      "sp_transfer_student",
    ]);
    const { rows } = await ownerPool.query<{ routine: string }>(
      `SELECT p.proname AS routine
         FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace
          AND NOT has_function_privilege('su_app', p.oid, 'EXECUTE')`,
    );
    expect(rows.map((r) => r.routine)).toEqual(["fn_finalize_attempt"]);
  });
});

describe("fix round 1: notifications (F1)", () => {
  const note = (c: PoolClient, recipient: number, sender: number | null) =>
    c.query(
      `INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body)
       VALUES ($1, $2, 'message', 'Тема', 'Текст') RETURNING id`,
      [recipient, sender],
    );

  test("teacher cannot forge the sender", () =>
    withTx(teacherPool, async (c) => {
      await failsWith(c, /SU_FORBIDDEN/, () =>
        note(c, own.students[0].userId, other.teacher.userId),
      );
      await failsWith(c, /SU_FORBIDDEN/, () => note(c, own.students[0].userId, null));
    }));

  test("teacher cannot notify students outside his courses or non-students", async () => {
    await withTx(teacherPool, async (c) => {
      await expect(note(c, other.students[0].userId, own.teacher.userId)).rejects.toThrow(
        /SU_FORBIDDEN/,
      );
    });
    await withTx(teacherPool, async (c) => {
      await expect(note(c, own.adminUserId, own.teacher.userId)).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("teacher cannot update notifications (no UPDATE privilege)", async () => {
    const id = await committed(ownerPool, async (c) => {
      await asActor(c, own.adminUserId);
      return (await note(c, own.students[0].userId, own.adminUserId)).rows[0].id as number;
    });
    await expect(
      teacherPool.query("UPDATE notifications SET read_at = now() WHERE id = $1", [id]),
    ).rejects.toMatchObject(denied);
  });

  test("student actor cannot insert; only the recipient marks read_at", async () => {
    await withTx(appPool, async (c) => {
      await asActor(c, own.students[0].userId);
      await expect(note(c, own.students[1].userId, own.students[0].userId)).rejects.toThrow(
        /SU_FORBIDDEN/,
      );
    });
    await withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      const id = (await note(c, own.students[0].userId, own.adminUserId)).rows[0].id;
      await asActor(c, own.students[1].userId);
      await failsWith(c, /SU_FORBIDDEN/, () =>
        c.query("UPDATE notifications SET read_at = now() WHERE id = $1", [id]),
      );
      await asActor(c, own.students[0].userId);
      await failsWith(c, /SU_FORBIDDEN/, () =>
        c.query("UPDATE notifications SET body = 'подмена' WHERE id = $1", [id]),
      );
      await c.query("UPDATE notifications SET read_at = now() WHERE id = $1", [id]);
    });
  });
});

describe("fix round 1: audit trail is write-protected (F2, F3)", () => {
  test("su_app and su_admin cannot write audit_logs, grade_history, student_status_history", async () => {
    for (const pool of [appPool, adminPool]) {
      for (const sql of [
        "DELETE FROM audit_logs",
        "UPDATE audit_logs SET db_user = 'x'",
        "INSERT INTO audit_logs (db_user, table_name, operation) VALUES ('x', 'x', 'INSERT')",
        "DELETE FROM grade_history",
        "UPDATE grade_history SET old_value = 1",
        "DELETE FROM student_status_history",
        "UPDATE student_status_history SET old_status = 'x'",
      ]) {
        await expect(pool.query(sql)).rejects.toMatchObject(denied);
      }
    }
  });

  test("triggers still write the trail on behalf of su_app", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await c.query("UPDATE users SET display_name = 'Имя' WHERE id = $1", [w.teacher.userId]);
      const { rows } = await c.query(
        "SELECT 1 FROM audit_logs WHERE table_name = 'users' AND record_id = $1 AND operation = 'UPDATE'",
        [w.teacher.userId],
      );
      expect(rows).toHaveLength(1);
      await c.query("UPDATE students SET status = 'academic_leave' WHERE id = $1", [
        w.students[0].id,
      ]);
      const h = await c.query("SELECT 1 FROM student_status_history WHERE student_id = $1", [
        w.students[0].id,
      ]);
      expect(h.rows).toHaveLength(1);
    }));
});

describe("fix round 1: su_admin cannot map itself to a teacher (F4)", () => {
  test("db_login = 'su_admin' on a teacher row gives no actor", async () => {
    const t = own.otherTeacher;
    await ownerPool.query("UPDATE teachers SET db_login = 'su_admin', user_id = $2 WHERE id = $1", [
      t.id,
      own.adminUserId,
    ]);
    try {
      await withTx(adminPool, async (c) => {
        await expect(c.query("CALL sp_archive_student($1)", [own.students[2].id])).rejects.toThrow(
          /SU_NO_ACTOR/,
        );
      });
    } finally {
      await ownerPool.query("UPDATE teachers SET db_login = NULL, user_id = $2 WHERE id = $1", [
        t.id,
        t.userId,
      ]);
    }
  });
});

describe("fix round 1: grade rules (F5)", () => {
  /** An exam-backed final grade of the other world, committed by the owner. */
  let examGradeId: number;
  let plainGradeId: number;

  beforeAll(async () => {
    await committed(ownerPool, async (c) => {
      await asActor(c, other.adminUserId);
      plainGradeId = await addGrade(c, other, other.teacher.userId);
      const exam = await c.query<{ id: number }>(
        `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, opens_at, closes_at,
                            max_attempts, created_by)
         VALUES ($1, 'exam', 'Экзамен', 30, 50, now() - interval '2 days', now() - interval '1 day',
                 1, $2) RETURNING id`,
        [other.course.id, other.teacher.userId],
      );
      const r = await c.query<{ id: number }>(
        `INSERT INTO exam_results (exam_id, student_id, attempt_no, passed, status, score_percent, started_at, deadline_at, finished_at)
         VALUES ($1, $2, 1, true, 'finished', 90, now() - interval '2 days', now() - interval '2 days' + interval '30 minutes',
                 now() - interval '2 days' + interval '20 minutes') RETURNING id`,
        [exam.rows[0].id, other.students[0].id],
      );
      const g = await c.query<{ id: number }>(
        `INSERT INTO grades (course_id, student_id, kind, value, created_by, exam_result_id)
         VALUES ($1, $2, 'final', 5, $3, $4) RETURNING id`,
        [other.course.id, other.students[0].id, other.teacher.userId, r.rows[0].id],
      );
      examGradeId = g.rows[0].id;
    });
  });

  afterAll(async () => {
    // The exam rows are removed in cleanup only through their grades/courses; drop them here.
    await committed(ownerPool, async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("DELETE FROM audit_logs WHERE table_name = 'grades' AND record_id = $1", [
        examGradeId,
      ]);
      await c.query("DELETE FROM grades WHERE id = $1", [examGradeId]);
      await c.query("DELETE FROM exam_results WHERE student_id = ANY($1)", [
        other.students.map((s) => s.id),
      ]);
      await c.query("DELETE FROM exams WHERE course_id = $1", [other.course.id]);
    });
  });

  test("another course's teacher cannot touch an exam-linked grade", () =>
    withTx(teacherPool, async (c) => {
      await expect(
        c.query("UPDATE grades SET comment = 'чужой' WHERE id = $1", [examGradeId]),
      ).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
    }));

  test("exam-linked grade: other teacher via su_app is refused, own student too", async () => {
    for (const who of [own.teacher.userId, other.students[0].userId]) {
      await withTx(appPool, async (c) => {
        await asActor(c, who);
        await failsWith(c, /SU_NOT_COURSE_TEACHER/, () =>
          c.query("UPDATE grades SET comment = 'правка' WHERE id = $1", [examGradeId]),
        );
      });
    }
  });

  test("fn_close_expired_attempts under a foreign actor still writes the final grade (R1)", async () => {
    for (const pick of [
      (w: World) => w.otherTeacher.userId,
      (w: World) => w.students[1].userId,
    ]) {
      await withTx(ownerPool, async (c) => {
        const w = await makeWorld(c);
        await asActor(c, w.teacher.userId);
        const e = await c.query(
          `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                              pass_percent, created_by)
           VALUES ($1, 'exam', 'X', now() - interval '3 hours', now() + interval '3 hours', 30, 3, 50, $2)
           RETURNING id`,
          [w.course.id, w.teacher.userId],
        );
        const q = await c.query(
          `INSERT INTO questions (exam_id, text, type, points, position)
           VALUES ($1, 'Q', 'single', 1, 1) RETURNING id`,
          [e.rows[0].id],
        );
        await c.query(
          `INSERT INTO answers (question_id, text, is_correct, position)
           VALUES ($1, 'A', true, 1), ($1, 'B', false, 2)`,
          [q.rows[0].id],
        );
        await c.query("UPDATE exams SET published_at = now() WHERE id = $1", [e.rows[0].id]);
        await c.query(
          `INSERT INTO exam_results (exam_id, student_id, attempt_no, started_at, deadline_at)
           VALUES ($1, $2, 1, now() - interval '2 hours', now() - interval '90 minutes')`,
          [e.rows[0].id, w.students[0].id],
        );
        await c.query("SET LOCAL ROLE su_app");
        await asActor(c, pick(w));
        const r = await c.query("SELECT fn_close_expired_attempts() AS n");
        expect(r.rows[0].n).toBe(1);
        const g = await c.query(
          "SELECT value FROM grades WHERE student_id = $1 AND kind = 'final' AND exam_result_id IS NOT NULL",
          [w.students[0].id],
        );
        expect(g.rows).toHaveLength(1);
      });
    }
  });

  test("the course teacher may edit the exam-linked grade's comment", () =>
    withTx(teacher2Pool, async (c) => {
      await c.query("UPDATE grades SET comment = 'свой' WHERE id = $1", [examGradeId]);
    }));

  test("created_by is pinned to the actor on INSERT and immutable on UPDATE", async () => {
    await withTx(teacherPool, async (c) => {
      await expect(addGrade(c, own, own.adminUserId)).rejects.toThrow(/SU_FORBIDDEN/);
    });
    await withTx(teacherPool, async (c) => {
      const id = await addGrade(c, own, own.teacher.userId);
      await expect(
        c.query("UPDATE grades SET created_by = $2 WHERE id = $1", [id, own.adminUserId]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
    // The administrator may set it freely.
    await withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      const id = await addGrade(c, own, own.teacher.userId);
      await c.query("UPDATE grades SET created_by = $2 WHERE id = $1", [id, own.adminUserId]);
    });
    expect(plainGradeId).toBeGreaterThan(0);
  });
});

describe("fix round 1: student archive/group only through procedures (F6)", () => {
  test("direct UPDATE of archived_at / group_id is refused for su_admin and su_app", async () => {
    await withTx(adminPool, async (c) => {
      await expect(
        c.query("UPDATE students SET archived_at = now() WHERE id = $1", [own.students[0].id]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
    await withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      await failsWith(c, /SU_FORBIDDEN/, () =>
        c.query("UPDATE students SET group_id = $2 WHERE id = $1", [
          own.students[0].id,
          own.otherGroup.id,
        ]),
      );
      // Other columns and a no-op assignment stay allowed.
      await c.query("UPDATE students SET group_id = group_id, last_name = 'Новая' WHERE id = $1", [
        own.students[0].id,
      ]);
    });
  });

  test("direct INSERT of an already archived student is refused for non-owners", () =>
    withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      await expect(
        c.query(
          `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year, archived_at)
           VALUES ($1, 'А', 'Б', DATE '2005-01-01', '+70000000000', 'arch-ins@example.test', 'ARCH-INS', 2024, now())`,
          [own.group.id],
        ),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    }));

  test("sp_transfer_student still changes the group for the administrator", () =>
    withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      await c.query("CALL sp_transfer_student($1, $2)", [own.students[0].id, own.otherGroup.id]);
      const { rows } = await c.query("SELECT group_id FROM students WHERE id = $1", [
        own.students[0].id,
      ]);
      expect(rows[0].group_id).toBe(own.otherGroup.id);
    }));
});

describe("fix round 1: separate teacher passwords (F7)", () => {
  test("t_demo2 cannot log in with t_demo1's password", async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    const bad = new Pool({
      host: url.hostname,
      port: Number(url.port || 5432),
      database: url.pathname.slice(1),
      user: "t_demo2",
      password: process.env.SU_T_DEMO1_PASSWORD,
      max: 1,
    });
    try {
      await expect(bad.query("SELECT 1")).rejects.toMatchObject({ code: "28P01" });
    } finally {
      await bad.end();
    }
  });

  test("teacher logins inherit su_teacher without ADMIN OPTION", async () => {
    const { rows } = await ownerPool.query(
      `SELECT m.inherit_option, m.admin_option
         FROM pg_auth_members m
         JOIN pg_roles r ON r.oid = m.roleid AND r.rolname = 'su_teacher'
         JOIN pg_roles u ON u.oid = m.member AND u.rolname = 't_demo1'`,
    );
    expect(rows).toEqual([{ inherit_option: true, admin_option: false }]);
  });
});

describe("fix round 1: default privileges (F8)", () => {
  test("new functions and procedures of the owner are closed to PUBLIC", async () => {
    await withTx(ownerPool, async (c) => {
      await c.query("CREATE FUNCTION public.tmp_f8_fn() RETURNS int LANGUAGE sql AS 'SELECT 1'");
      await c.query("CREATE PROCEDURE public.tmp_f8_proc() LANGUAGE sql AS 'SELECT 1'");
      const { rows } = await c.query(
        `SELECT p.proname, has_function_privilege('public', p.oid, 'EXECUTE') AS pub
           FROM pg_proc p WHERE p.proname IN ('tmp_f8_fn', 'tmp_f8_proc') ORDER BY 1`,
      );
      expect(rows).toEqual([
        { proname: "tmp_f8_fn", pub: false },
        { proname: "tmp_f8_proc", pub: false },
      ]);
    });
  });
});
