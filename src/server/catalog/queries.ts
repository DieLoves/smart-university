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

export type CurriculumItem = {
  id: number;
  subjectId: number;
  subjectName: string;
  hours: number;
  credits: number;
  controlForm: string;
};
export type SemesterPlan = { semesterNo: number; curriculumId: number | null; items: CurriculumItem[] };

export const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** Учебный план специальности: всегда 8 семестров, нет плана — curriculumId null и пустой список. */
export async function getCurricula(specialtyId: number): Promise<SemesterPlan[]> {
  const rows = await prisma.curriculum.findMany({
    where: { specialtyId },
    select: {
      id: true,
      semesterNo: true,
      subjects: {
        select: {
          id: true,
          subjectId: true,
          hours: true,
          credits: true,
          controlForm: true,
          subject: { select: { name: true } },
        },
      },
    },
  });
  const bySemester = new Map(rows.map((r) => [r.semesterNo, r]));
  return SEMESTERS.map((semesterNo) => {
    const row = bySemester.get(semesterNo);
    const items = (row?.subjects ?? [])
      .map(({ subject, ...s }) => ({ ...s, subjectName: subject.name }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "ru"));
    return { semesterNo, curriculumId: row?.id ?? null, items };
  });
}
