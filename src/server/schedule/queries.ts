import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { pairOf } from "@/lib/pairs";
import { periodLabel } from "@/lib/periods";
import { byRu } from "@/lib/sort";
import { addDays } from "@/lib/week";
import { localDateOf, zonedTimeToUtc } from "@/lib/zoned-time";

export type ScheduleView = "group" | "teacher" | "room";

export type WeekLesson = {
  lessonId: number;
  courseId: number;
  startsAt: Date;
  endsAt: Date;
  /** Местная дата занятия, YYYY-MM-DD. */
  day: string;
  /** Номер пары с нуля; null — вне сетки. */
  pair: number | null;
  subject: string;
  groupId: number;
  groupName: string;
  teacherId: number;
  teacherName: string;
  classroomId: number;
  classroomName: string;
  topic: string | null;
};

type WeekRow = {
  lesson_id: number;
  course_id: number;
  starts_at: Date;
  ends_at: Date;
  subject_name: string;
  group_id: number;
  group_name: string;
  teacher_id: number;
  teacher_name: string;
  classroom_id: number;
  classroom_name: string;
  topic: string | null;
};

/** Границы недели [понедельник 00:00, следующий понедельник 00:00) в APP_TIMEZONE. */
function weekBounds(week: string): { from: Date; to: Date } {
  return { from: zonedTimeToUtc(week, "00:00"), to: zonedTimeToUtc(addDays(week, 7), "00:00") };
}

const FILTERS: Record<ScheduleView, Prisma.Sql> = {
  group: Prisma.sql`v.group_id`,
  teacher: Prisma.sql`v.teacher_id`,
  room: Prisma.sql`v.classroom_id`,
};

/** Занятия группы, преподавателя или аудитории за неделю (понедельник `week`), по времени начала. */
export async function getWeek(p: { view: ScheduleView; id: number; week: string }): Promise<WeekLesson[]> {
  const { from, to } = weekBounds(p.week);
  const rows = await prisma.$queryRaw<WeekRow[]>`
    SELECT v.lesson_id, v.course_id, v.starts_at, v.ends_at, v.subject_name, v.group_id, v.group_name,
           v.teacher_id, v.teacher_name, v.classroom_id, v.classroom_name, s.topic
      FROM v_schedule_full v
      JOIN schedule s ON s.id = v.lesson_id
     WHERE ${FILTERS[p.view]} = ${p.id} AND v.starts_at >= ${from} AND v.starts_at < ${to}
     ORDER BY v.starts_at, v.lesson_id`;
  return rows.map((r) => ({
    lessonId: r.lesson_id,
    courseId: r.course_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    day: localDateOf(r.starts_at),
    pair: pairOf(r.starts_at),
    subject: r.subject_name,
    groupId: r.group_id,
    groupName: r.group_name,
    teacherId: r.teacher_id,
    teacherName: r.teacher_name,
    classroomId: r.classroom_id,
    classroomName: r.classroom_name,
    topic: r.topic,
  }));
}

export type ScheduleTargets = {
  groups: { id: number; label: string }[];
  teachers: { id: number; label: string }[];
  rooms: { id: number; label: string }[];
};

/** Варианты переключателя «Группа / Преподаватель / Аудитория». */
export async function listScheduleTargets(): Promise<ScheduleTargets> {
  const [groups, teachers, rooms] = await Promise.all([
    prisma.group.findMany({ select: { id: true, name: true } }),
    prisma.teacher.findMany({ select: { id: true, lastName: true, firstName: true, middleName: true } }),
    prisma.classroom.findMany({ select: { id: true, name: true } }),
  ]);
  return {
    groups: groups.map((g) => ({ id: g.id, label: g.name })).sort((a, b) => byRu(a.label, b.label)),
    teachers: teachers
      .map((t) => ({ id: t.id, label: [t.lastName, t.firstName, t.middleName].filter(Boolean).join(" ") }))
      .sort((a, b) => byRu(a.label, b.label)),
    rooms: rooms.map((r) => ({ id: r.id, label: r.name })).sort((a, b) => byRu(a.label, b.label)),
  };
}

export type CourseOption = { id: number; label: string };

/**
 * Назначения семестра для выбора курса занятия: «Дисциплина · группа · преподаватель». Без periodId —
 * текущий семестр (CURRENT_DATE между началом и концом), а если сегодня вне семестров — последний.
 */
export async function listCoursesForLesson(periodId?: number): Promise<{ periodLabel: string | null; courses: CourseOption[] }> {
  const currentId =
    periodId ??
    (
      await prisma.$queryRaw<{ id: number }[]>`
        SELECT id FROM academic_periods WHERE CURRENT_DATE BETWEEN starts_on AND ends_on ORDER BY starts_on DESC, id DESC LIMIT 1`
    )[0]?.id;
  const period =
    currentId !== undefined
      ? await prisma.academicPeriod.findUnique({ where: { id: currentId } })
      : await prisma.academicPeriod.findFirst({ orderBy: [{ startsOn: "desc" }, { id: "desc" }] });
  if (!period) return { periodLabel: null, courses: [] };

  const rows = await prisma.teacherSubject.findMany({
    where: { periodId: period.id },
    select: {
      id: true,
      subject: { select: { name: true } },
      group: { select: { name: true } },
      teacher: { select: { lastName: true, firstName: true, middleName: true } },
    },
  });
  const courses = rows
    .map((c) => ({
      id: c.id,
      label: [
        c.subject.name,
        c.group.name,
        [c.teacher.lastName, c.teacher.firstName, c.teacher.middleName].filter(Boolean).join(" "),
      ].join(" · "),
    }))
    .sort((a, b) => byRu(a.label, b.label));
  return { periodLabel: periodLabel(period.yearStart, period.term), courses };
}

export type WeekConflict = { lessonId: number; otherLessonId: number; kind: "teacher" | "room" | "group" };

/** Пересечения занятий за неделю (fn_schedule_conflicts). В норме пусто: конфликты не пускает триггер. */
export async function getWeekConflicts(week: string): Promise<WeekConflict[]> {
  const { from, to } = weekBounds(week);
  const rows = await prisma.$queryRaw<{ lesson_id: number; other_lesson_id: number; kind: WeekConflict["kind"] }[]>`
    SELECT lesson_id, other_lesson_id, kind FROM fn_schedule_conflicts(${from}::timestamptz, ${to}::timestamptz)`;
  return rows.map((r) => ({ lessonId: r.lesson_id, otherLessonId: r.other_lesson_id, kind: r.kind }));
}
