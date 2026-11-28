import "server-only";
import { withActor, type Actor } from "@/server/db";
import type { FacultyInput, GroupInput, SpecialtyInput } from "./schemas";

// Каждая запись — в withActor: триггер admin-only (0010) видит, кто пишет, и не даёт записать
// никому, кроме администратора. Нарушения UNIQUE/FK доходят до действия как исключения Prisma.

/** Без id — создаёт, с id — изменяет. */
export async function saveFaculty(actor: Actor, { id, ...data }: FacultyInput): Promise<void> {
  await withActor(actor, (tx) =>
    id ? tx.faculty.update({ where: { id }, data }) : tx.faculty.create({ data }),
  );
}

export async function deleteFaculty(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.faculty.delete({ where: { id } }));
}

export async function saveSpecialty(actor: Actor, { id, ...data }: SpecialtyInput): Promise<void> {
  await withActor(actor, (tx) =>
    id ? tx.specialty.update({ where: { id }, data }) : tx.specialty.create({ data }),
  );
}

export async function deleteSpecialty(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.specialty.delete({ where: { id } }));
}

export async function saveGroup(actor: Actor, { id, ...data }: GroupInput): Promise<void> {
  await withActor(actor, (tx) => (id ? tx.group.update({ where: { id }, data }) : tx.group.create({ data })));
}

export async function deleteGroup(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.group.delete({ where: { id } }));
}
