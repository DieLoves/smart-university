import "server-only";
import { prisma } from "@/server/db";
import { APP_TIMEZONE } from "@/lib/format";
import { addDays } from "@/lib/week";
import { localDateOf, zonedTimeToUtc } from "@/lib/zoned-time";
import { listMyExams, type StudentExam } from "@/server/exams/student";

/**
 * Read models of the three role dashboards. Each function takes the id of the user that the
 * caller has already authenticated (requireRole) and never trusts ids coming from the client.
 */

export type AdminSummary = {
  students: number;
  teachers: number;
  groups: number;
  pending: number;
  recentPending: { id: number; email: string; displayName: string; role: string; createdAt: Date }[];
};

export async function getAdminSummary(): Promise<AdminSummary> {
  const [students, teachers, groups, pending, recentPending] = await Promise.all([
    prisma.student.count({ where: { archivedAt: null } }),
    prisma.teacher.count(),
    prisma.group.count(),
    prisma.user.count({ where: { status: "pending" } }),
    prisma.user.findMany({
      where: { status: "pending" },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, email: true, displayName: true, createdAt: true, role: { select: { code: true } } },
    }),
  ]);
  return {
    students,
    teachers,
    groups,
    pending,
    recentPending: recentPending.map(({ role, ...u }) => ({ ...u, role: role.code })),
  };
}

export type TeacherDashboard = {
  courses: { id: number; subject: string; group: string; hours: number }[];
  today: { id: number; startsAt: Date; endsAt: Date; subject: string; group: string; classroom: string }[];
};

/** null when the user has no teacher card (an account not linked yet). */
export async function getTeacherDashboard(userId: number): Promise<TeacherDashboard | null> {
  const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  if (!teacher) return null;

  const [courses, today] = await Promise.all([
    prisma.teacherSubject.findMany({
      where: { teacherId: teacher.id },
      orderBy: [{ subject: { name: "asc" } }, { group: { name: "asc" } }],
      select: { id: true, hours: true, subject: { select: { name: true } }, group: { select: { name: true } } },
    }),
    // "Today" is the calendar day in APP_TIMEZONE, not in the server's time zone.
    prisma.$queryRaw<TeacherDashboard["today"]>`
      SELECT s.id, s.starts_at AS "startsAt", s.ends_at AS "endsAt",
             sj.name AS subject, g.name AS "group", c.name AS classroom
        FROM schedule s
        JOIN teacher_subjects ts ON ts.id = s.course_id
        JOIN subjects sj ON sj.id = ts.subject_id
        JOIN groups g ON g.id = ts.group_id
        JOIN classrooms c ON c.id = s.classroom_id
       WHERE ts.teacher_id = ${teacher.id}
         AND (s.starts_at AT TIME ZONE ${APP_TIMEZONE})::date = (now() AT TIME ZONE ${APP_TIMEZONE})::date
       ORDER BY s.starts_at`,
  ]);

  return {
    courses: courses.map((c) => ({ id: c.id, subject: c.subject.name, group: c.group.name, hours: c.hours })),
    today,
  };
}

export type DebtReason = "low_grade" | "low_attendance" | "exam_failed";

export type StudentDashboard = {
  group: string;
  gpa: number | null;
  /** Share of attended lessons, %; excused absences are not counted. */
  attendance: number | null;
  /** One entry per course in debt; a course may be in debt for several reasons at once. */
  debts: { courseId: number; subject: string; reasons: DebtReason[] }[];
  /** Занятия группы сегодня и завтра (день в APP_TIMEZONE), по времени начала. */
  lessons: StudentLesson[];
  /** Тесты, которые можно проходить сейчас, затем те, что откроются позже (не больше 5). */
  exams: StudentExam[];
};

export type StudentLesson = {
  id: number;
  day: "today" | "tomorrow";
  startsAt: Date;
  endsAt: Date;
  subject: string;
  teacher: string;
  classroom: string;
};

const NEAREST_EXAMS = 5;

/** null when the user has no student card. GPA, attendance and debts come from the SQL layer. */
export async function getStudentDashboard(userId: number): Promise<StudentDashboard | null> {
  const student = await prisma.student.findUnique({
    where: { userId },
    select: { id: true, groupId: true, group: { select: { name: true } } },
  });
  if (!student) return null;

  const todayDate = localDateOf(new Date());
  const todayStart = zonedTimeToUtc(todayDate, "00:00");
  const tomorrowStart = zonedTimeToUtc(addDays(todayDate, 1), "00:00");
  const dayAfterStart = zonedTimeToUtc(addDays(todayDate, 2), "00:00");

  // Views never write: an abandoned attempt past its deadline is scored first (no cron), so the
  // final exam grade is already in GPA and debts. Runs as su_app and needs no actor.
  await prisma.$queryRaw`SELECT fn_close_expired_attempts()`;

  const [[stats], debts, lessonRows, myExams] = await Promise.all([
    prisma.$queryRaw<{ gpa: number | null; attendance: number | null }[]>`
      SELECT fn_student_gpa(${student.id}::int)::float8 AS gpa,
             fn_attendance_percent(${student.id}::int)::float8 AS attendance`,
    // v_academic_debts has one row per (course, reason): group the reasons of each course.
    prisma.$queryRaw<StudentDashboard["debts"]>`
      SELECT course_id AS "courseId", subject_name AS subject, array_agg(reason ORDER BY reason) AS reasons
        FROM v_academic_debts
       WHERE student_id = ${student.id}
       GROUP BY course_id, subject_name
       ORDER BY subject_name`,
    prisma.$queryRaw<Omit<StudentLesson, "day">[]>`
      SELECT lesson_id AS id, starts_at AS "startsAt", ends_at AS "endsAt", subject_name AS subject,
             teacher_name AS teacher, classroom_name AS classroom
        FROM v_schedule_full
       WHERE group_id = ${student.groupId} AND starts_at >= ${todayStart} AND starts_at < ${dayAfterStart}
       ORDER BY starts_at, lesson_id`,
    listMyExams(userId),
  ]);

  return {
    group: student.group.name,
    gpa: stats?.gpa ?? null,
    attendance: stats?.attendance ?? null,
    debts,
    lessons: lessonRows.map((l) => ({ ...l, day: l.startsAt < tomorrowStart ? ("today" as const) : ("tomorrow" as const) })),
    exams: myExams ? [...myExams.available, ...myExams.upcoming].slice(0, NEAREST_EXAMS) : [],
  };
}
