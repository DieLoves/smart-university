import "server-only";
import { withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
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

export const TEACHER_UNCHANGED_MESSAGE = "Преподаватель не изменился";

/**
 * Меняет только преподавателя: занятость проверяет триггер (SU_SCHEDULE_TEACHER_BUSY). Занятия остаются.
 * Тот же преподаватель — не замена: ошибка под полем, запись не делаем.
 */
export async function reassignTeacher(actor: Actor, id: number, teacherId: number): Promise<void> {
  await withActor(actor, async (tx) => {
    const current = await tx.teacherSubject.findUniqueOrThrow({ where: { id }, select: { teacherId: true } });
    if (current.teacherId === teacherId) throw new FieldRuleError("teacherId", TEACHER_UNCHANGED_MESSAGE);
    await tx.teacherSubject.update({ where: { id }, data: { teacherId } });
  });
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
