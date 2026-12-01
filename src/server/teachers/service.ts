import "server-only";
import { withActor, type Actor } from "@/server/db";
import type { TeacherInput } from "./schemas";

// Запись — в withActor: триггер admin-only (0010) видит, кто пишет.

/** Без id — создаёт, с id — изменяет. Пустое отчество хранится как NULL. */
export async function saveTeacher(actor: Actor, { id, middleName, ...rest }: TeacherInput): Promise<void> {
  const data = { ...rest, middleName: middleName ?? null };
  await withActor(actor, (tx) => (id ? tx.teacher.update({ where: { id }, data }) : tx.teacher.create({ data })));
}

/** Преподавателя с назначениями база не отдаст (FK): действие превратит это в сообщение. */
export async function deleteTeacher(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.teacher.delete({ where: { id } }));
}
