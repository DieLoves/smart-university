import "server-only";
import { prisma } from "@/server/db";

export type GroupNode = { id: number; name: string; admissionYear: number; studentsCount: number };
export type SpecialtyNode = { id: number; name: string; code: string; groups: GroupNode[] };
export type FacultyNode = { id: number; name: string; code: string; specialties: SpecialtyNode[] };

/** Факультеты → специальности → группы с числом неархивных студентов. Всё по алфавиту. */
export async function getStructure(): Promise<FacultyNode[]> {
  const faculties = await prisma.faculty.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      specialties: {
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          code: true,
          groups: {
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              admissionYear: true,
              _count: { select: { students: { where: { archivedAt: null } } } },
            },
          },
        },
      },
    },
  });

  return faculties.map((f) => ({
    ...f,
    specialties: f.specialties.map((s) => ({
      ...s,
      groups: s.groups.map(({ _count, ...g }) => ({ ...g, studentsCount: _count.students })),
    })),
  }));
}

/** Группы для выпадающих списков; facultyId — чтобы сузить список выбранным факультетом. */
export async function listGroupsForSelect(): Promise<{ id: number; name: string; facultyId: number }[]> {
  const groups = await prisma.group.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, specialty: { select: { facultyId: true } } },
  });
  return groups.map((g) => ({ id: g.id, name: g.name, facultyId: g.specialty.facultyId }));
}

export function listFacultiesForSelect(): Promise<{ id: number; name: string }[]> {
  return prisma.faculty.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export function listSpecialtiesForSelect(): Promise<{ id: number; name: string; code: string }[]> {
  return prisma.specialty.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, code: true } });
}
