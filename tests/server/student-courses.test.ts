import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Actor } from "@/server/db";
import { startExam } from "@/server/exams/student";
import { getCourseExams, getCourseJournal, getStudentCourse, listMyCourses } from "@/server/student-courses";
import { addDays } from "@/lib/week";
import { pairRange } from "@/lib/pairs";
import { localDateOf } from "@/lib/zoned-time";
import { ownerPool } from "../db/client";
import { makeWorld, removeWorlds, type World } from "../db/factory";

vi.mock("server-only", () => ({}));

// «Мои курсы» и страница курса студента. Фикстуры коммитятся (приложение читает через su_app),
// триггеры на время заполнения выключены (replica), как в student-grades.test.ts.
let w: World;
let other: World;
let openTestId: number;
let upcomingExamId: number;
let attemptId: number;
let gradedLesson: number;
const today = localDateOf(new Date());
const examOpensAt = new Date(Date.now() + 2 * 86_400_000);

beforeAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    w = await makeWorld(c);
    other = await makeWorld(c);
    await c.query("SET LOCAL session_replication_role = replica");
    const lesson = async (date: string, pair: number) => {
      const { startsAt, endsAt } = pairRange(date, pair);
      const r = await c.query<{ id: number }>(
        `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id`,
        [w.course.id, w.classroom.id, startsAt, endsAt],
      );
      return r.rows[0].id;
    };
    const s = w.students[0].id;
    gradedLesson = await lesson(addDays(today, -10), 0);
    const presentLesson = await lesson(addDays(today, -5), 0);
    await lesson(addDays(today, -3), 0); // прошло, но ни отметки, ни оценки
    await lesson(addDays(today, 3), 0); // будущее
    await c.query(
      `INSERT INTO grades (course_id, student_id, lesson_id, kind, value, comment, created_by)
       VALUES ($1, $2, $3, 'current', 4, 'Хорошо', $4), ($1, $2, NULL, 'control', 5, 'Контрольная', $4)`,
      [w.course.id, s, gradedLesson, w.teacher.userId],
    );
    await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $3, 'absent'), ($2, $3, 'present')`, [
      gradedLesson,
      presentLesson,
      s,
    ]);
    const exam = (kind: string, title: string, opensAt: Date | null) =>
      c.query<{ id: number }>(
        `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts, pass_percent,
                            created_by, published_at)
         VALUES ($1, $2, $3, $4, CASE WHEN $4::timestamptz IS NULL THEN NULL ELSE $4::timestamptz + interval '2 hours' END,
                 20, CASE WHEN $2 = 'exam' THEN 1 END, 50, $5, now())
         RETURNING id`,
        [w.course.id, kind, title, opensAt, w.teacher.userId],
      );
    openTestId = (await exam("test", "Открытый тест", null)).rows[0].id;
    upcomingExamId = (await exam("exam", "Будущий экзамен", examOpensAt)).rows[0].id;
    await c.query(
      `INSERT INTO questions (exam_id, text, type, points, position) VALUES ($1, 'Вопрос', 'single', 1, 0)`,
      [openTestId],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  const student: Actor = { userId: w.students[0].userId, role: "student" };
  attemptId = await startExam(student, openTestId);
});

afterAll(async () => {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const courses = [w.course.id];
    const exams = "SELECT id FROM exams WHERE course_id = ANY($1)";
    await c.query(`DELETE FROM exam_result_answers WHERE result_id IN (SELECT id FROM exam_results WHERE exam_id IN (${exams}))`, [courses]);
    await c.query(`DELETE FROM exam_results WHERE exam_id IN (${exams})`, [courses]);
    await c.query(`DELETE FROM questions WHERE exam_id IN (${exams})`, [courses]);
    await c.query(`DELETE FROM exams WHERE course_id = ANY($1)`, [courses]);
    await c.query(`DELETE FROM audit_logs WHERE actor_user_id = $1 AND table_name IN ('exam_results', 'exam_result_answers')`, [
      w.students[0].userId,
    ]);
    await removeWorlds(c, [w, other]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  await prisma.$disconnect();
});

describe("listMyCourses", () => {
  it("cards of the semester: open tests and the next exam date", async () => {
    const my = await listMyCourses(w.students[0].userId);
    expect(my?.periodId).toBe(w.period.id);
    expect(my!.courses).toHaveLength(1);
    const card = my!.courses[0];
    expect(card).toMatchObject({ courseId: w.course.id, openTests: 1, avg: 4.5 });
    expect(card.nextExamAt?.getTime()).toBe(examOpensAt.getTime());
  });

  it("archived or unlinked student → null", async () => {
    expect(await listMyCourses(w.adminUserId)).toBeNull();
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("UPDATE students SET archived_at = now() WHERE id = $1", [other.students[2].id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await listMyCourses(other.students[2].userId)).toBeNull();
  });
});

describe("listMyCourses: attempts of former courses", () => {
  it("after a transfer (enrollment dropped) the attempt stays visible in pastAttempts", async () => {
    const second: Actor = { userId: w.students[1].userId, role: "student" };
    const id = await startExam(second, openTestId);
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2", [w.students[1].id, w.course.id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const my = (await listMyCourses(second.userId))!;
    expect(my.courses.map((x) => x.courseId)).not.toContain(w.course.id);
    expect(my.pastAttempts.map((a) => a.resultId)).toEqual([id]);
    expect(my.pastAttempts[0]).toMatchObject({ courseId: w.course.id, examId: openTestId });
    // У студента с активной записью попытки остаются на странице курса, а не здесь.
    expect((await listMyCourses(w.students[0].userId))!.pastAttempts).toEqual([]);
  });
});

describe("getStudentCourse", () => {
  it("own course: header data", async () => {
    const course = await getStudentCourse(w.students[0].userId, w.course.id);
    expect(course).toMatchObject({ courseId: w.course.id, avg: 4.5, final: null, debts: [] });
    expect(course!.subject).toBeTruthy();
    expect(course!.teacher).toContain("Учитель-teacher");
    expect(course!.group).toBeTruthy();
    expect(course!.period).toBeTruthy();
  });

  it("foreign or unknown course → null", async () => {
    expect(await getStudentCourse(w.students[0].userId, other.course.id)).toBeNull();
    expect(await getStudentCourse(w.students[0].userId, 2_000_000_000)).toBeNull();
    expect(await getStudentCourse(w.teacher.userId, w.course.id)).toBeNull();
  });
});

describe("getCourseExams", () => {
  it("tests of the course grouped, attempts by exam", async () => {
    const exams = await getCourseExams(w.students[0].userId, w.course.id);
    expect(exams!.available.map((e) => e.examId)).toEqual([openTestId]);
    expect(exams!.upcoming.map((e) => e.examId)).toEqual([upcomingExamId]);
    expect(exams!.done).toEqual([]);
    const attempts = exams!.attempts.get(openTestId)!;
    expect(attempts.map((a) => a.resultId)).toEqual([attemptId]);
    expect(attempts[0].courseId).toBe(w.course.id);
    expect(exams!.attempts.has(upcomingExamId)).toBe(false);
  });

  it("foreign course → null", async () => {
    expect(await getCourseExams(w.students[0].userId, other.course.id)).toBeNull();
  });
});

describe("getCourseJournal", () => {
  it("past lessons with marks and grades without a lesson, newest first", async () => {
    const rows = (await getCourseJournal(w.students[0].userId, w.course.id))!;
    // Оценка без занятия (сегодня), занятие 5 дней назад (был), занятие 10 дней назад (оценка + «н»).
    expect(rows.map((r) => r.key[0])).toEqual(["g", "l", "l"]);
    expect(rows[0]).toMatchObject({ attendance: null, grades: [{ kind: "control", value: 5, comment: "Контрольная" }] });
    expect(rows[1]).toMatchObject({ attendance: "present", grades: [] });
    expect(rows[2]).toMatchObject({ key: `l${gradedLesson}`, attendance: "absent", grades: [{ kind: "current", value: 4, comment: "Хорошо" }] });
  });

  it("foreign course → null", async () => {
    expect(await getCourseJournal(w.students[0].userId, other.course.id)).toBeNull();
  });
});
