import "server-only";
import { prisma } from "@/server/db";
import { PAGE_SIZE } from "@/lib/search-params";
import type { Prisma } from "@/generated/prisma/client";

export type UserRow = {
  id: number;
  email: string;
  displayName: string;
  role: "admin" | "teacher" | "student";
  status: "pending" | "active" | "blocked";
  createdAt: Date;
  /** Привязанная карточка: «Иванов Пётр · SU-2026-00001» (студент) или ФИО (преподаватель). */
  card: string | null;
  pendingCardNo: string | null;
};

/**
 * Учётные записи, страница по PAGE_SIZE, свежие регистрации сверху. Поиск — каждое слово запроса в e-mail или имени, без учёта регистра.
 */
export async function listUsers(p: { q?: string; role?: string; status?: string; page: number }): Promise<{
  rows: UserRow[];
  total: number;
}> {
  const words = (p.q ?? "").split(/\s+/).filter(Boolean);
  const where: Prisma.UserWhereInput = {
    ...(p.role ? { role: { code: p.role } } : {}),
    ...(p.status ? { status: p.status } : {}),
    AND: words.map((word) => ({
      OR: [
        { email: { contains: word, mode: "insensitive" as const } },
        { displayName: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (Math.max(1, p.page) - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        email: true,
        displayName: true,
        status: true,
        createdAt: true,
        pendingCardNo: true,
        role: { select: { code: true } },
        student: { select: { lastName: true, firstName: true, cardNo: true } },
        teacher: { select: { lastName: true, firstName: true, middleName: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    total,
    rows: users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      role: u.role.code as UserRow["role"],
      status: u.status as UserRow["status"],
      createdAt: u.createdAt,
      pendingCardNo: u.pendingCardNo,
      card: u.student
        ? `${u.student.lastName} ${u.student.firstName} · ${u.student.cardNo}`
        : u.teacher
          ? [u.teacher.lastName, u.teacher.firstName, u.teacher.middleName].filter(Boolean).join(" ")
          : null,
    })),
  };
}

/** Карточки преподавателей без учётной записи: из них выбирают, к какой привязать ждущую запись. */
export async function listTeacherCardsWithoutAccount(): Promise<{ id: number; label: string }[]> {
  const teachers = await prisma.teacher.findMany({
    where: { userId: null },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    select: { id: true, lastName: true, firstName: true, middleName: true, email: true },
  });
  return teachers.map((t) => ({
    id: t.id,
    label: `${[t.lastName, t.firstName, t.middleName].filter(Boolean).join(" ")} · ${t.email}`,
  }));
}

/** Данные страницы «Профиль»: кто вошёл и к какой карточке привязана его запись. */
export async function getProfile(userId: number): Promise<{
  email: string;
  createdAt: Date;
  details: { label: string; value: string }[];
}> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      email: true,
      createdAt: true,
      student: { select: { cardNo: true, group: { select: { name: true } } } },
      teacher: { select: { department: true, position: true } },
    },
  });
  const details = u.student
    ? [
        { label: "Студенческий билет", value: u.student.cardNo },
        { label: "Группа", value: u.student.group.name },
      ]
    : u.teacher
      ? [
          { label: "Кафедра", value: u.teacher.department },
          { label: "Должность", value: u.teacher.position },
        ]
      : [];
  return { email: u.email, createdAt: u.createdAt, details };
}
