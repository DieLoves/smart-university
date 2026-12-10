import "server-only";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/service";
import { getWeek, type WeekLesson } from "./queries";

export type MyWeek =
  | { lessons: WeekLesson[] }
  /** Расписания нет вообще: нет карточки или студент в архиве. */
  | { lessons: null; reason: "no_card" | "archived" };

/**
 * Неделя «моего» расписания по уже проверенному пользователю (requireRole): преподавателя находят по
 * teachers.user_id, студента — по students.user_id и показывают занятия его группы. Идентификаторы из
 * адреса не принимаются.
 */
export async function getMyWeek(user: Pick<CurrentUser, "id" | "role">, week: string): Promise<MyWeek> {
  if (user.role === "teacher") {
    const teacher = await prisma.teacher.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (!teacher) return { lessons: null, reason: "no_card" };
    return { lessons: await getWeek({ view: "teacher", id: teacher.id, week }) };
  }
  if (user.role === "student") {
    const student = await prisma.student.findUnique({
      where: { userId: user.id },
      select: { groupId: true, archivedAt: true },
    });
    if (!student) return { lessons: null, reason: "no_card" };
    if (student.archivedAt) return { lessons: null, reason: "archived" };
    return { lessons: await getWeek({ view: "group", id: student.groupId, week }) };
  }
  return { lessons: null, reason: "no_card" };
}
