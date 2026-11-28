import "server-only";
import { withActor, type Actor } from "@/server/db";
import type { ClassroomInput, SubjectInput } from "./schemas";

// Каждая запись — в withActor: триггер admin-only (0010) видит, кто пишет. Нарушения UNIQUE/FK/CHECK
// доходят до действия как исключения Prisma.

/** Без id — создаёт, с id — изменяет. */
export async function saveSubject(actor: Actor, { id, ...data }: SubjectInput): Promise<void> {
  await withActor(actor, (tx) => (id ? tx.subject.update({ where: { id }, data }) : tx.subject.create({ data })));
}

export async function deleteSubject(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.subject.delete({ where: { id } }));
}

export async function saveClassroom(actor: Actor, { id, ...data }: ClassroomInput): Promise<void> {
  await withActor(actor, (tx) =>
    id ? tx.classroom.update({ where: { id }, data }) : tx.classroom.create({ data }),
  );
}

export async function deleteClassroom(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.classroom.delete({ where: { id } }));
}
