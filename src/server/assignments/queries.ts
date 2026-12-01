import "server-only";
import { prisma } from "@/server/db";
import { periodLabel } from "@/server/teachers/queries";

export type AssignmentRow = {
  id: number;
  teacher: string;
  teacherId: number;
  subject: string;
  group: string;
  hours: number;
  lessonsCount: number;
  studentsCount: number;
};

export type PeriodOption = { id: number; label: string; current: boolean };

const byRu = (a: string, b: string) => a.localeCompare(b, "ru");

/**
 * Назначения «преподаватель × дисциплина × группа» выбранного семестра. Без periodId — текущий
 * (CURRENT_DATE между началом и концом), а если сегодня вне семестров — последний по дате начала.
 * periodId в результате — какой семестр реально показан (null, если семестров нет).
 */
export async function listAssignments(p: { periodId?: number; groupId?: number; teacherId?: number }): Promise<{
  periods: PeriodOption[];
  periodId: number | null;
  rows: AssignmentRow[];
}> {
  const [periods, currentIds] = await Promise.all([
    prisma.academicPeriod.findMany({ orderBy: [{ startsOn: "desc" }, { id: "desc" }] }),
    prisma.$queryRaw<{ id: number }[]>`
      SELECT id FROM academic_periods WHERE CURRENT_DATE BETWEEN starts_on AND ends_on ORDER BY starts_on DESC, id DESC`,
  ]);
  const current = new Set(currentIds.map((r) => r.id));
  const options: PeriodOption[] = periods.map((x) => ({
    id: x.id,
    label: periodLabel(x.yearStart, x.term),
    current: current.has(x.id),
  }));
  const shown = p.periodId ?? currentIds[0]?.id ?? periods[0]?.id ?? null;
  if (shown === null) return { periods: options, periodId: null, rows: [] };

  const courses = await prisma.teacherSubject.findMany({
    where: {
      periodId: shown,
      ...(p.groupId ? { groupId: p.groupId } : {}),
      ...(p.teacherId ? { teacherId: p.teacherId } : {}),
    },
    select: {
      id: true,
      hours: true,
      teacherId: true,
      teacher: { select: { lastName: true, firstName: true, middleName: true } },
      subject: { select: { name: true } },
      group: { select: { name: true } },
      _count: { select: { lessons: true, enrollments: { where: { status: "active" } } } },
    },
  });

  const rows = courses
    .map((c) => ({
      id: c.id,
      teacher: [c.teacher.lastName, c.teacher.firstName, c.teacher.middleName].filter(Boolean).join(" "),
      teacherId: c.teacherId,
      subject: c.subject.name,
      group: c.group.name,
      hours: c.hours,
      lessonsCount: c._count.lessons,
      studentsCount: c._count.enrollments,
    }))
    .sort((a, b) => byRu(a.group, b.group) || byRu(a.subject, b.subject) || a.id - b.id);

  return { periods: options, periodId: shown, rows };
}
