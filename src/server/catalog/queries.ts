import "server-only";
import { prisma } from "@/server/db";

export type SubjectRow = {
  id: number;
  name: string;
  code: string;
  credits: number;
  hours: number;
  /** В скольких учебных планах (семестрах) дисциплина стоит. */
  usedInCurricula: number;
  /** Сколько курсов (преподаватель × группа × семестр) её ведут. */
  coursesCount: number;
};

export type ClassroomRow = { id: number; name: string; building: string; capacity: number; lessonsCount: number };

/** Дисциплины по алфавиту со счётчиками использования. */
export async function listSubjects(): Promise<SubjectRow[]> {
  const rows = await prisma.subject.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      credits: true,
      hours: true,
      _count: { select: { curriculumSubjects: true, courses: true } },
    },
  });
  return rows.map(({ _count, ...s }) => ({
    ...s,
    usedInCurricula: _count.curriculumSubjects,
    coursesCount: _count.courses,
  }));
}

export function listSubjectsForSelect(): Promise<{ id: number; name: string }[]> {
  return prisma.subject.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** Аудитории по названию с числом занятий в расписании. */
export async function listClassrooms(): Promise<ClassroomRow[]> {
  const rows = await prisma.classroom.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, building: true, capacity: true, _count: { select: { lessons: true } } },
  });
  return rows.map(({ _count, ...r }) => ({ ...r, lessonsCount: _count.lessons }));
}
