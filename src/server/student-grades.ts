import "server-only";
import { prisma } from "@/server/db";
import { periodLabel } from "@/lib/periods";
import { byRu } from "@/lib/sort";
import type { DebtReason } from "@/server/dashboards";

/*
 * «Оценки и посещаемость» студента: по курсам выбранного семестра. Средний, посещаемость (без
 * уважительных пропусков в знаменателе) и причины долга считает БД (fn_course_avg,
 * fn_attendance_percent, v_academic_debts); здесь только чтение и раскладка по курсам.
 * Студент определяется по учётной записи (students.user_id), id из адреса не принимаются.
 */

export type GradeKind = "current" | "control" | "final";

export type StudentGrade = {
  id: number;
  /** Дата занятия, если оценка за занятие, иначе дата выставления. */
  date: Date;
  kind: GradeKind;
  value: number;
  comment: string | null;
};

export type CourseGrades = {
  courseId: number;
  subject: string;
  teacher: string;
  /** Новые сверху. */
  grades: StudentGrade[];
  avg: number | null;
  /** %, уважительные пропуски не в знаменателе; null — отметок нет. */
  attendancePercent: number | null;
  /** Пропуски по меткам журнала: «н» — absent, «оп» — late, «у» — excused. */
  absences: { absent: number; late: number; excused: number };
  final: number | null;
  debts: DebtReason[];
};

export type MyGrades = {
  periods: { id: number; label: string }[];
  /** Какой семестр показан; null — у студента нет курсов. */
  periodId: number | null;
  courses: CourseGrades[];
};

/**
 * Курсы студента (активная запись) за семестр: по умолчанию текущий из его семестров, а вне
 * семестров — последний. Нет карточки студента или она в архиве → null.
 */
export async function getMyGrades(studentUserId: number, periodId?: number): Promise<MyGrades | null> {
  const student = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true, archivedAt: true },
  });
  if (!student || student.archivedAt) return null;

  // Оценка итогового экзамена попадает в список только после закрытия брошенных попыток.
  await prisma.$queryRaw`SELECT fn_close_expired_attempts()`;

  const periodRows = await prisma.$queryRaw<{ id: number; year_start: number; term: string; current: boolean }[]>`
    SELECT p.id, p.year_start, p.term, CURRENT_DATE BETWEEN p.starts_on AND p.ends_on AS current
      FROM academic_periods p
     WHERE EXISTS (SELECT 1 FROM enrollments e JOIN teacher_subjects ts ON ts.id = e.course_id
                    WHERE e.student_id = ${student.id} AND e.status = 'active' AND ts.period_id = p.id)
     ORDER BY p.starts_on DESC, p.id DESC`;
  const periods = periodRows.map((p) => ({ id: p.id, label: periodLabel(p.year_start, p.term) }));
  const shown =
    (periodId !== undefined && periods.some((p) => p.id === periodId) ? periodId : undefined) ??
    periodRows.find((p) => p.current)?.id ??
    periods[0]?.id ??
    null;
  if (shown === null) return { periods, periodId: null, courses: [] };

  const [courseRows, gradeRows, debtRows] = await Promise.all([
    prisma.$queryRaw<
      {
        course_id: number;
        subject: string;
        teacher: string;
        avg: number | null;
        attendance_percent: number | null;
        absent: number;
        late: number;
        excused: number;
      }[]
    >`
      SELECT ts.id AS course_id, sj.name AS subject,
             concat_ws(' ', t.last_name, t.first_name, t.middle_name) AS teacher,
             fn_course_avg(${student.id}::int, ts.id)::float8 AS avg,
             fn_attendance_percent(${student.id}::int, ts.id)::float8 AS attendance_percent,
             count(a.id) FILTER (WHERE a.status = 'absent')::int AS absent,
             count(a.id) FILTER (WHERE a.status = 'late')::int AS late,
             count(a.id) FILTER (WHERE a.status = 'excused')::int AS excused
        FROM enrollments e
        JOIN teacher_subjects ts ON ts.id = e.course_id
        JOIN subjects sj ON sj.id = ts.subject_id
        JOIN teachers t ON t.id = ts.teacher_id
        LEFT JOIN schedule s ON s.course_id = ts.id
        LEFT JOIN attendance a ON a.lesson_id = s.id AND a.student_id = e.student_id
       WHERE e.student_id = ${student.id} AND e.status = 'active' AND ts.period_id = ${shown}
       GROUP BY ts.id, sj.name, t.last_name, t.first_name, t.middle_name`,
    prisma.$queryRaw<
      { id: number; course_id: number; at: Date; kind: GradeKind; value: number; comment: string | null }[]
    >`
      SELECT g.id, g.course_id, COALESCE(s.starts_at, g.created_at) AS at, g.kind, g.value, g.comment
        FROM grades g
        JOIN teacher_subjects ts ON ts.id = g.course_id
        LEFT JOIN schedule s ON s.id = g.lesson_id
       WHERE g.student_id = ${student.id} AND ts.period_id = ${shown}
       ORDER BY COALESCE(s.starts_at, g.created_at) DESC, g.id DESC`,
    prisma.$queryRaw<{ course_id: number; reasons: DebtReason[] }[]>`
      SELECT d.course_id, array_agg(d.reason ORDER BY d.reason) AS reasons
        FROM v_academic_debts d
        JOIN teacher_subjects ts ON ts.id = d.course_id
       WHERE d.student_id = ${student.id} AND ts.period_id = ${shown}
       GROUP BY d.course_id`,
  ]);

  const debts = new Map(debtRows.map((d) => [d.course_id, d.reasons]));
  const courses = courseRows
    .map((c): CourseGrades => {
      const grades = gradeRows
        .filter((g) => g.course_id === c.course_id)
        .map((g) => ({ id: g.id, date: g.at, kind: g.kind, value: g.value, comment: g.comment }));
      return {
        courseId: c.course_id,
        subject: c.subject,
        teacher: c.teacher,
        grades,
        avg: c.avg,
        attendancePercent: c.attendance_percent,
        absences: { absent: c.absent, late: c.late, excused: c.excused },
        final: grades.find((g) => g.kind === "final")?.value ?? null,
        debts: debts.get(c.course_id) ?? [],
      };
    })
    .sort((a, b) => byRu(a.subject, b.subject));
  return { periods, periodId: shown, courses };
}
