import "server-only";
import { withActor, type Actor } from "@/server/db";
import type { AssignmentInput } from "./schemas";

// Запись — в withActor: триггеры 0009/0010 видят, кто пишет, и проверяют роль и занятость.

/** Создаёт назначение; триггер записывает на курс студентов группы (studying, не в архиве). */
export async function createAssignment(actor: Actor, data: AssignmentInput): Promise<{ id: number; enrolled: number }> {
  return withActor(actor, async (tx) => {
    const { id } = await tx.teacherSubject.create({ data, select: { id: true } });
    const enrolled = await tx.enrollment.count({ where: { courseId: id } });
    return { id, enrolled };
  });
}

/** Меняет только преподавателя: занятость проверяет триггер (SU_SCHEDULE_TEACHER_BUSY). Занятия остаются. */
export async function reassignTeacher(actor: Actor, id: number, teacherId: number): Promise<void> {
  await withActor(actor, (tx) => tx.teacherSubject.update({ where: { id }, data: { teacherId } }));
}

/**
 * Удаляет назначение вместе с записями студентов на курс. Если есть занятия или оценки, база откажет
 * (FK), и транзакция откатит и удаление записей.
 */
export async function deleteAssignment(actor: Actor, id: number): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.enrollment.deleteMany({ where: { courseId: id } });
    await tx.teacherSubject.delete({ where: { id } });
  });
}
