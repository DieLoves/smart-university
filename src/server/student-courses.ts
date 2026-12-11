import "server-only";
import { prisma } from "@/server/db";
import { listMyAttempts, listMyExams, type MyAttempt, type StudentExam } from "@/server/exams/student";
import type { AttendanceStatus } from "@/server/journal/constants";
import { periodLabel } from "@/lib/periods";
import { getMyGrades, type CourseGrades, type GradeKind } from "@/server/student-grades";

/*
 * «Мои курсы» и страница курса студента. Показатели курса (средний, посещаемость, долги) уже
 * считает getMyGrades, тесты и попытки — listMyExams / listMyAttempts; здесь они собираются по курсу.
 * Студент определяется по учётной записи; курс из адреса принимается, только если на него есть
 * активная запись этого студента (иначе null → страница «не найдено»).
 */

// ---------------------------------------------------------------- «Мои курсы»

export type MyCourseCard = CourseGrades & {
  /** Сколько тестов курса можно начать или продолжить сейчас. */
  openTests: number;
  /** Когда откроется ближайший экзамен курса; null — запланированных нет. */
  nextExamAt: Date | null;
};

export type MyCourses = {
  periods: { id: number; label: string }[];
  periodId: number | null;
  courses: MyCourseCard[];
  /**
   * Попытки по курсам, на которые у студента больше нет активной записи (перевод в другую группу,
   * смена статуса): страницы такого курса нет, а история попыток (ТЗ §4.6) должна остаться видна.
   */
  pastAttempts: MyAttempt[];
};

/** Карточки курсов семестра (по умолчанию — как в «Оценках»). Нет карточки студента или архив → null. */
export async function listMyCourses(studentUserId: number, periodId?: number): Promise<MyCourses | null> {
  const [grades, exams, attempts, active] = await Promise.all([
    getMyGrades(studentUserId, periodId),
    listMyExams(studentUserId),
    listMyAttempts(studentUserId),
    prisma.$queryRaw<{ course_id: number }[]>`
      SELECT e.course_id
        FROM enrollments e JOIN students s ON s.id = e.student_id
       WHERE s.user_id = ${studentUserId} AND e.status = 'active'`,
  ]);
  if (!grades || !exams || !attempts) return null;
  const activeCourses = new Set(active.map((r) => r.course_id));

  const courses = grades.courses.map((c): MyCourseCard => {
    const nextExam = exams.upcoming
      .filter((e) => e.courseId === c.courseId && e.kind === "exam" && e.opensAt)
      .map((e) => e.opensAt!.getTime())
      .sort((a, b) => a - b)[0];
    return {
      ...c,
      openTests: exams.available.filter((e) => e.courseId === c.courseId).length,
      nextExamAt: nextExam === undefined ? null : new Date(nextExam),
    };
  });
  const pastAttempts = attempts.filter((a) => !activeCourses.has(a.courseId));
  return { periods: grades.periods, periodId: grades.periodId, courses, pastAttempts };
}

// ---------------------------------------------------------------- страница курса

/** id карточки студента, если у него активная запись на курс; иначе null. */
async function enrolledStudentId(studentUserId: number, courseId: number): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ id: number }[]>`
    SELECT s.id
      FROM students s
      JOIN enrollments e ON e.student_id = s.id AND e.course_id = ${courseId} AND e.status = 'active'
     WHERE s.user_id = ${studentUserId} AND s.archived_at IS NULL`;
  return rows[0]?.id ?? null;
}

export type StudentCourse = CourseGrades & { group: string; period: string };

/** Шапка страницы курса. Чужой, несуществующий курс или не студент → null. */
export async function getStudentCourse(studentUserId: number, courseId: number): Promise<StudentCourse | null> {
  if ((await enrolledStudentId(studentUserId, courseId)) === null) return null;
  const [info] = await prisma.$queryRaw<{ period_id: number; group: string; year_start: number; term: string }[]>`
    SELECT ts.period_id, g.name AS "group", p.year_start, p.term
      FROM teacher_subjects ts
      JOIN groups g ON g.id = ts.group_id
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE ts.id = ${courseId}`;
  // Семестр — самого курса, а не «текущий»: курс прошлого семестра тоже открывается.
  const grades = await getMyGrades(studentUserId, info.period_id);
  const course = grades?.courses.find((c) => c.courseId === courseId);
  if (!course) return null;
  return { ...course, group: info.group, period: periodLabel(info.year_start, info.term) };
}

export type CourseExams = {
  available: StudentExam[];
  upcoming: StudentExam[];
  done: StudentExam[];
  /** Попытки по тестам курса (ключ — examId), новые первыми. */
  attempts: Map<number, MyAttempt[]>;
};

/** Тесты курса и попытки по ним. Чужой курс → null. */
export async function getCourseExams(studentUserId: number, courseId: number): Promise<CourseExams | null> {
  if ((await enrolledStudentId(studentUserId, courseId)) === null) return null;
  const [exams, attempts] = await Promise.all([listMyExams(studentUserId), listMyAttempts(studentUserId)]);
  if (!exams || !attempts) return null;

  const ofCourse = (list: StudentExam[]) => list.filter((e) => e.courseId === courseId);
  const byExam = new Map<number, MyAttempt[]>();
  for (const a of attempts) if (a.courseId === courseId) byExam.set(a.examId, [...(byExam.get(a.examId) ?? []), a]);
  return { available: ofCourse(exams.available), upcoming: ofCourse(exams.upcoming), done: ofCourse(exams.done), attempts: byExam };
}

export type JournalRow = {
  /** "l<lessonId>" — занятие, "g<gradeId>" — оценка без занятия. */
  key: string;
  date: Date;
  attendance: AttendanceStatus | null;
  grades: { id: number; kind: GradeKind; value: number; comment: string | null }[];
};

/**
 * Вкладка «Оценки и посещаемость» курса: прошедшие занятия с отметкой или оценкой и оценки без
 * занятия, новые первыми. Чужой курс → null.
 */
export async function getCourseJournal(studentUserId: number, courseId: number): Promise<JournalRow[] | null> {
  const studentId = await enrolledStudentId(studentUserId, courseId);
  if (studentId === null) return null;

  const [lessons, grades] = await Promise.all([
    prisma.$queryRaw<{ id: number; starts_at: Date; status: AttendanceStatus | null }[]>`
      SELECT s.id, s.starts_at, a.status
        FROM schedule s
        LEFT JOIN attendance a ON a.lesson_id = s.id AND a.student_id = ${studentId}
       WHERE s.course_id = ${courseId} AND s.starts_at <= now()`,
    prisma.$queryRaw<
      { id: number; lesson_id: number | null; kind: GradeKind; value: number; comment: string | null; created_at: Date }[]
    >`
      SELECT g.id, g.lesson_id, g.kind, g.value, g.comment, g.created_at
        FROM grades g
       WHERE g.course_id = ${courseId} AND g.student_id = ${studentId}
       ORDER BY g.created_at, g.id`,
  ]);

  const rows = new Map<string, JournalRow>();
  for (const l of lessons) rows.set(`l${l.id}`, { key: `l${l.id}`, date: l.starts_at, attendance: l.status, grades: [] });
  for (const g of grades) {
    const grade = { id: g.id, kind: g.kind, value: g.value, comment: g.comment };
    const lessonRow = g.lesson_id === null ? undefined : rows.get(`l${g.lesson_id}`);
    if (lessonRow) lessonRow.grades.push(grade);
    else rows.set(`g${g.id}`, { key: `g${g.id}`, date: g.created_at, attendance: null, grades: [grade] });
  }
  return [...rows.values()]
    .filter((r) => r.attendance !== null || r.grades.length > 0)
    .sort((a, b) => b.date.getTime() - a.date.getTime() || b.key.localeCompare(a.key));
}
