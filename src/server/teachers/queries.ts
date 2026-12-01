import "server-only";
import { prisma } from "@/server/db";
import { PAGE_SIZE } from "@/lib/search-params";
import type { Prisma } from "@/generated/prisma/client";

export type TeacherRow = {
  id: number;
  fullName: string;
  department: string;
  position: string;
  email: string;
  coursesCount: number;
  hasAccount: boolean;
};

export type TeacherCard = {
  id: number;
  lastName: string;
  firstName: string;
  middleName: string | null;
  email: string;
  phone: string;
  department: string;
  position: string;
  dbLogin: string | null;
  account: { email: string; status: string } | null;
  /** Нагрузка по семестрам (v_teacher_load), свежие сверху. isCurrent — семестр, в который попадает сегодня. */
  load: { periodLabel: string; coursesCount: number; groupsCount: number; hoursTotal: number; isCurrent: boolean }[];
  courses: { id: number; subject: string; group: string; period: string; hours: number }[];
};

/** «Осень 2026» — учебный год начинается осенью; «Весна 2027» — весна следующего календарного года. */
export function periodLabel(yearStart: number, term: string): string {
  return term === "fall" ? `Осень ${yearStart}` : `Весна ${yearStart + 1}`;
}

const fullNameOf = (t: { lastName: string; firstName: string; middleName: string | null }) =>
  [t.lastName, t.firstName, t.middleName].filter(Boolean).join(" ");

const byRu = (a: string, b: string) => a.localeCompare(b, "ru");

/**
 * Преподаватели по фамилии, страница по PAGE_SIZE. Поиск — каждое слово запроса должно встретиться
 * в ФИО или e-mail без учёта регистра (ILIKE; преподавателей десятки, индекс не нужен).
 */
export async function listTeachers(p: { q?: string; department?: string; page: number }): Promise<{
  rows: TeacherRow[];
  total: number;
  departments: string[];
}> {
  const words = (p.q ?? "").split(/\s+/).filter(Boolean);
  const where: Prisma.TeacherWhereInput = {
    ...(p.department ? { department: p.department } : {}),
    AND: words.map((word) => ({
      OR: [
        { lastName: { contains: word, mode: "insensitive" as const } },
        { firstName: { contains: word, mode: "insensitive" as const } },
        { middleName: { contains: word, mode: "insensitive" as const } },
        { email: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };

  const [rows, total, deps] = await Promise.all([
    prisma.teacher.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      skip: (Math.max(1, p.page) - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        department: true,
        position: true,
        email: true,
        userId: true,
        _count: { select: { courses: true } },
      },
    }),
    prisma.teacher.count({ where }),
    prisma.teacher.findMany({ distinct: ["department"], select: { department: true } }),
  ]);

  return {
    rows: rows.map((t) => ({
      id: t.id,
      fullName: fullNameOf(t),
      department: t.department,
      position: t.position,
      email: t.email,
      coursesCount: t._count.courses,
      hasAccount: t.userId !== null,
    })),
    total,
    departments: deps.map((d) => d.department).sort(byRu),
  };
}

/** Для выпадающих списков (назначения): id и ФИО по алфавиту. */
export async function listTeachersForSelect(): Promise<{ id: number; name: string }[]> {
  const rows = await prisma.teacher.findMany({
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    select: { id: true, lastName: true, firstName: true, middleName: true },
  });
  return rows.map((t) => ({ id: t.id, name: fullNameOf(t) }));
}

type LoadRow = {
  year_start: number;
  term: string;
  courses_count: bigint;
  groups_count: bigint;
  hours_total: bigint;
  is_current: boolean;
};

/** Карточка преподавателя; null — такого id нет. */
export async function getTeacher(id: number): Promise<TeacherCard | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return null;

  const t = await prisma.teacher.findUnique({
    where: { id },
    select: {
      id: true,
      lastName: true,
      firstName: true,
      middleName: true,
      email: true,
      phone: true,
      department: true,
      position: true,
      dbLogin: true,
      user: { select: { email: true, status: true } },
      courses: {
        select: {
          id: true,
          hours: true,
          subject: { select: { name: true } },
          group: { select: { name: true } },
          period: { select: { yearStart: true, term: true, startsOn: true } },
        },
      },
    },
  });
  if (!t) return null;

  const load = await prisma.$queryRaw<LoadRow[]>`
    SELECT p.year_start, p.term, l.courses_count, l.groups_count, l.hours_total,
           CURRENT_DATE BETWEEN p.starts_on AND p.ends_on AS is_current
      FROM v_teacher_load l
      JOIN academic_periods p ON p.id = l.period_id
     WHERE l.teacher_id = ${id}
     ORDER BY p.starts_on DESC`;

  const { user, courses, ...rest } = t;
  return {
    ...rest,
    account: user,
    load: load.map((l) => ({
      periodLabel: periodLabel(l.year_start, l.term),
      coursesCount: Number(l.courses_count),
      groupsCount: Number(l.groups_count),
      hoursTotal: Number(l.hours_total),
      isCurrent: l.is_current,
    })),
    courses: courses
      .sort((a, b) => +b.period.startsOn - +a.period.startsOn || byRu(a.subject.name, b.subject.name))
      .map((c) => ({
        id: c.id,
        subject: c.subject.name,
        group: c.group.name,
        period: periodLabel(c.period.yearStart, c.period.term),
        hours: c.hours,
      })),
  };
}
