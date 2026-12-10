import "server-only";
import { prisma } from "@/server/db";
import { periodLabel } from "@/lib/periods";
import { byRu } from "@/lib/sort";
import { addDays } from "@/lib/week";
import { localDateOf, zonedTimeToUtc } from "@/lib/zoned-time";
import { ATTENDANCE_LABELS, type AttendanceStatus } from "./constants";

const fullName = (s: { lastName: string; firstName: string; middleName: string | null }) =>
  [s.lastName, s.firstName, s.middleName].filter(Boolean).join(" ");

/** Курс, который ведёт преподаватель с этим user id; чужой или несуществующий курс → false. */
async function teachesCourse(teacherUserId: number, courseId: number): Promise<boolean> {
  const n = await prisma.teacherSubject.count({ where: { id: courseId, teacher: { userId: teacherUserId } } });
  return n > 0;
}

export type MyCourse = {
  courseId: number;
  subject: string;
  groupName: string;
  periodLabel: string;
  hours: number;
  students: number;
  lessons: number;
  avg: number | null;
};

/** Курсы преподавателя за семестр (по умолчанию текущий, а вне семестров — последний). */
export async function listMyCourses(teacherUserId: number, periodId?: number): Promise<MyCourse[]> {
  const rows = await prisma.$queryRaw<
    {
      course_id: number;
      subject: string;
      group_name: string;
      year_start: number;
      term: string;
      hours: number;
      students: number;
      lessons: number;
      avg: number | null;
    }[]
  >`
    WITH shown AS (
      SELECT COALESCE(
               ${periodId ?? null}::int,
               (SELECT id FROM academic_periods WHERE CURRENT_DATE BETWEEN starts_on AND ends_on
                 ORDER BY starts_on DESC, id DESC LIMIT 1),
               (SELECT id FROM academic_periods ORDER BY starts_on DESC, id DESC LIMIT 1)) AS id
    )
    SELECT ts.id AS course_id, sj.name AS subject, g.name AS group_name, p.year_start, p.term, ts.hours,
           (SELECT count(*)::int FROM enrollments e WHERE e.course_id = ts.id AND e.status = 'active') AS students,
           (SELECT count(*)::int FROM schedule s WHERE s.course_id = ts.id) AS lessons,
           (SELECT round(avg(gr.value), 2)::float8
              FROM grades gr
              JOIN enrollments e ON e.course_id = gr.course_id AND e.student_id = gr.student_id AND e.status = 'active'
             WHERE gr.course_id = ts.id) AS avg
      FROM teacher_subjects ts
      JOIN teachers t ON t.id = ts.teacher_id
      JOIN subjects sj ON sj.id = ts.subject_id
      JOIN groups g ON g.id = ts.group_id
      JOIN academic_periods p ON p.id = ts.period_id
     WHERE t.user_id = ${teacherUserId} AND ts.period_id = (SELECT id FROM shown)`;
  return rows
    .map((r) => ({
      courseId: r.course_id,
      subject: r.subject,
      groupName: r.group_name,
      periodLabel: periodLabel(r.year_start, r.term),
      hours: r.hours,
      students: r.students,
      lessons: r.lessons,
      avg: r.avg,
    }))
    .sort((a, b) => byRu(a.subject, b.subject) || byRu(a.groupName, b.groupName));
}

export type RosterStudent = {
  studentId: number;
  fullName: string;
  cardNo: string;
  avg: number | null;
  attendancePercent: number | null;
  /** Причины долга по курсу из v_academic_debts (low_grade, low_attendance, exam_failed, …). */
  debts: string[];
  final: number | null;
};

/** Студенты курса с активной записью; чужой курс → null. */
export async function getCourseRoster(teacherUserId: number, courseId: number): Promise<RosterStudent[] | null> {
  if (!(await teachesCourse(teacherUserId, courseId))) return null;
  const rows = await prisma.$queryRaw<
    {
      student_id: number;
      last_name: string;
      first_name: string;
      middle_name: string | null;
      card_no: string;
      avg: number | null;
      attendance_percent: number | null;
      debts: string[];
      final_value: number | null;
    }[]
  >`
    SELECT st.id AS student_id, st.last_name, st.first_name, st.middle_name, st.card_no,
           fn_course_avg(st.id, e.course_id)::float8 AS avg,
           fn_attendance_percent(st.id, e.course_id)::float8 AS attendance_percent,
           COALESCE((SELECT array_agg(d.reason ORDER BY d.reason) FROM v_academic_debts d
                      WHERE d.student_id = st.id AND d.course_id = e.course_id), '{}') AS debts,
           (SELECT g.value FROM grades g
             WHERE g.student_id = st.id AND g.course_id = e.course_id AND g.kind = 'final') AS final_value
      FROM enrollments e
      JOIN students st ON st.id = e.student_id
     WHERE e.course_id = ${courseId} AND e.status = 'active'`;
  return rows
    .map((r) => ({
      studentId: r.student_id,
      fullName: fullName({ lastName: r.last_name, firstName: r.first_name, middleName: r.middle_name }),
      cardNo: r.card_no,
      avg: r.avg,
      attendancePercent: r.attendance_percent,
      debts: r.debts,
      final: r.final_value,
    }))
    .sort((a, b) => byRu(a.fullName, b.fullName));
}

export type GradebookCell = { attendance: AttendanceStatus | null; grade: number | null; comment: string | null };

export type CourseHeader = { courseId: number; subject: string; groupName: string; periodLabel: string };

/** Дисциплина, группа и семестр курса для заголовков страниц; чужой или несуществующий курс → null. */
export async function getMyCourse(teacherUserId: number, courseId: number): Promise<CourseHeader | null> {
  const course = await prisma.teacherSubject.findFirst({
    where: { id: courseId, teacher: { userId: teacherUserId } },
    select: { subject: { select: { name: true } }, group: { select: { name: true } }, period: true },
  });
  if (!course) return null;
  return {
    courseId,
    subject: course.subject.name,
    groupName: course.group.name,
    periodLabel: periodLabel(course.period.yearStart, course.period.term),
  };
}

export type Gradebook = {
  course: CourseHeader;
  /** Прошедшие и сегодняшние занятия по возрастанию времени. */
  lessons: { lessonId: number; startsAt: Date; topic: string | null }[];
  students: {
    studentId: number;
    fullName: string;
    avg: number | null;
    attendancePercent: number | null;
    debt: boolean;
    final: number | null;
  }[];
  cells: Record<`${number}:${number}`, GradebookCell>;
};

/**
 * Данные сетки журнала курса; чужой курс → null. Комментарий ячейки — с оценки, а если оценки нет,
 * то с отметки посещаемости (см. правило в service.ts).
 */
export async function getGradebook(teacherUserId: number, courseId: number): Promise<Gradebook | null> {
  const course = await getMyCourse(teacherUserId, courseId);
  if (!course) return null;

  const endOfToday = zonedTimeToUtc(addDays(localDateOf(new Date()), 1), "00:00");
  const [roster, lessons, marks, grades] = await Promise.all([
    getCourseRoster(teacherUserId, courseId),
    prisma.lesson.findMany({
      where: { courseId, startsAt: { lt: endOfToday } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      select: { id: true, startsAt: true, topic: true },
    }),
    prisma.attendance.findMany({ where: { lesson: { courseId } }, select: { lessonId: true, studentId: true, status: true, comment: true } }),
    prisma.grade.findMany({
      where: { courseId, kind: "current", lessonId: { not: null } },
      select: { lessonId: true, studentId: true, value: true, comment: true },
    }),
  ]);

  const cells: Gradebook["cells"] = {};
  const cell = (studentId: number, lessonId: number) =>
    (cells[`${studentId}:${lessonId}`] ??= { attendance: null, grade: null, comment: null });
  for (const m of marks) {
    const c = cell(m.studentId, m.lessonId);
    c.attendance = m.status as AttendanceStatus;
    c.comment = m.comment;
  }
  for (const g of grades) {
    const c = cell(g.studentId, g.lessonId!);
    c.grade = g.value;
    c.comment = g.comment ?? c.comment;
  }

  return {
    course,
    lessons: lessons.map((l) => ({ lessonId: l.id, startsAt: l.startsAt, topic: l.topic })),
    students: (roster ?? []).map((s) => ({
      studentId: s.studentId,
      fullName: s.fullName,
      avg: s.avg,
      attendancePercent: s.attendancePercent,
      debt: s.debts.length > 0,
      final: s.final,
    })),
    cells,
  };
}

export type CellHistoryEntry = { at: Date; actor: string | null; source: "grade" | "attendance"; text: string };

type Json = Record<string, unknown> | null;

const quoted = (v: unknown) => `«${String(v)}»`;
const statusLabel = (v: unknown) => ATTENDANCE_LABELS[v as AttendanceStatus] ?? String(v);

/** Текст изменения: пары «поле: было → стало» только по тем полям, что изменились. */
function describe(
  what: "Оценка" | "Посещаемость",
  old: { value: unknown; comment: unknown } | null,
  next: { value: unknown; comment: unknown } | null,
  show: (v: unknown) => string,
): string | null {
  const parts: string[] = [];
  if (!old && next) parts.push(`${what} ${what === "Оценка" ? "выставлена" : "отмечена"}: ${show(next.value)}`);
  else if (old && !next) parts.push(`${what} снята (была ${show(old.value)})`);
  else if (old && next && old.value !== next.value) parts.push(`${what}: ${show(old.value)} → ${show(next.value)}`);
  const oc = old?.comment ?? null;
  const nc = next?.comment ?? null;
  if (oc !== nc) {
    if (oc === null) parts.push(`комментарий: ${quoted(nc)}`);
    else if (nc === null) parts.push(`комментарий удалён (был ${quoted(oc)})`);
    else parts.push(`комментарий: ${quoted(oc)} → ${quoted(nc)}`);
  }
  return parts.length ? parts.join("; ") : null;
}

/**
 * История ячейки по времени: правки оценки (grade_history) и посещаемости (audit_logs). Оценки,
 * которые уже удалены, находим по аудиту grades (по занятию и студенту записано в old_data/new_data).
 * Чужой курс или занятие не этого курса → null.
 */
export async function getCellHistory(
  teacherUserId: number,
  p: { courseId: number; lessonId: number; studentId: number },
): Promise<CellHistoryEntry[] | null> {
  if (!(await teachesCourse(teacherUserId, p.courseId))) return null;
  const lesson = await prisma.lesson.findUnique({ where: { id: p.lessonId }, select: { courseId: true } });
  if (!lesson || lesson.courseId !== p.courseId) return null;

  const lessonKey = String(p.lessonId);
  const studentKey = String(p.studentId);
  const [gradeRows, auditRows] = await Promise.all([
    prisma.$queryRaw<
      { changed_at: Date; actor: string | null; operation: string; old_value: number | null; new_value: number | null; old_comment: string | null; new_comment: string | null }[]
    >`
      SELECT h.changed_at, u.display_name AS actor, h.operation, h.old_value, h.new_value, h.old_comment, h.new_comment
        FROM grade_history h
        LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.student_id = ${p.studentId} AND h.course_id = ${p.courseId}
         AND h.grade_id IN (
               SELECT a.record_id FROM audit_logs a
                WHERE a.table_name = 'grades'
                  AND COALESCE(a.new_data, a.old_data) ->> 'lesson_id' = ${lessonKey}
                  AND COALESCE(a.new_data, a.old_data) ->> 'student_id' = ${studentKey}
                  AND COALESCE(a.new_data, a.old_data) ->> 'kind' = 'current')
       ORDER BY h.changed_at, h.id`,
    prisma.$queryRaw<{ created_at: Date; actor: string | null; old_data: Json; new_data: Json }[]>`
      SELECT a.created_at, u.display_name AS actor, a.old_data, a.new_data
        FROM audit_logs a
        LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.table_name = 'attendance'
         AND COALESCE(a.new_data, a.old_data) ->> 'lesson_id' = ${lessonKey}
         AND COALESCE(a.new_data, a.old_data) ->> 'student_id' = ${studentKey}
       ORDER BY a.created_at, a.id`,
  ]);

  const entries: (CellHistoryEntry & { order: number })[] = [];
  for (const r of gradeRows) {
    const old = r.operation === "INSERT" ? null : { value: r.old_value, comment: r.old_comment };
    const next = r.operation === "DELETE" ? null : { value: r.new_value, comment: r.new_comment };
    const text = describe("Оценка", old, next, String);
    if (text) entries.push({ at: r.changed_at, actor: r.actor, source: "grade", text, order: 0 });
  }
  for (const r of auditRows) {
    const old = r.old_data ? { value: r.old_data.status, comment: r.old_data.comment } : null;
    const next = r.new_data ? { value: r.new_data.status, comment: r.new_data.comment } : null;
    const text = describe("Посещаемость", old, next, statusLabel);
    if (text) entries.push({ at: r.created_at, actor: r.actor, source: "attendance", text, order: 1 });
  }
  return entries
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order)
    .map((e) => ({ at: e.at, actor: e.actor, source: e.source, text: e.text }));
}
