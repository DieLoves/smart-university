import "server-only";
import { cache } from "react";
import { prisma } from "@/server/db";
import { PAGE_SIZE, clampPage } from "@/lib/search-params";

export type InboxItem = {
  id: number;
  kind: string;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
  /** Кто отправил; null — система (например, уведомление о низком балле без актора). */
  sender: string | null;
};

/** Входящие пользователя: сначала новые, 25 на странице; unread — сколько всего непрочитанных. */
export async function listMyNotifications(userId: number, page: number) {
  const where = { recipientUserId: userId };
  const [total, unread] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  const current = clampPage(page, total, PAGE_SIZE);
  const rows = await prisma.notification.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      kind: true,
      title: true,
      body: true,
      readAt: true,
      createdAt: true,
      sender: { select: { displayName: true } },
    },
  });
  const items: InboxItem[] = rows.map(({ sender, ...n }) => ({ ...n, sender: sender?.displayName ?? null }));
  return { items, total, unread, page: current };
}

/** Число непрочитанных для колокольчика в шапке; cache — один запрос на рендер. */
export const countUnread = cache((userId: number) =>
  prisma.notification.count({ where: { recipientUserId: userId, readAt: null } }),
);

/** Группы, где преподаватель ведёт хотя бы один курс, — кому он может написать. */
export function listTeacherGroups(teacherUserId: number): Promise<{ id: number; name: string }[]> {
  return prisma.$queryRaw<{ id: number; name: string }[]>`
    SELECT DISTINCT g.id, g.name
      FROM teacher_subjects ts
      JOIN teachers t ON t.id = ts.teacher_id
      JOIN groups g ON g.id = ts.group_id
     WHERE t.user_id = ${teacherUserId}
     ORDER BY g.name, g.id`;
}
