import "server-only";
import { pairRange } from "@/lib/pairs";
import { withActor, type Actor } from "@/server/db";
import type { CreateLessonInput, UpdateLessonInput } from "./schemas";

// Запись — в withActor: триггер 0012 пускает к schedule только администратора, а конфликты
// преподавателя, аудитории и группы ловит trg_schedule_conflict (SU_SCHEDULE_*).

export async function createLesson(actor: Actor, data: CreateLessonInput): Promise<{ id: number }> {
  const { startsAt, endsAt } = pairRange(data.date, data.pair);
  return withActor(actor, (tx) =>
    tx.lesson.create({
      data: { courseId: data.courseId, classroomId: data.classroomId, startsAt, endsAt, topic: data.topic ?? null },
      select: { id: true },
    }),
  );
}

/** Переносит занятие (дата, пара, аудитория) и меняет тему; курс не меняется. */
export async function updateLesson(actor: Actor, data: UpdateLessonInput): Promise<void> {
  const { startsAt, endsAt } = pairRange(data.date, data.pair);
  await withActor(actor, (tx) =>
    tx.lesson.update({
      where: { id: data.lessonId },
      data: { classroomId: data.classroomId, startsAt, endsAt, topic: data.topic ?? null },
    }),
  );
}

/** Удаляет занятие; с отметками посещаемости или оценками база откажет (SU_FORBIDDEN). */
export async function deleteLesson(actor: Actor, lessonId: number): Promise<void> {
  await withActor(actor, (tx) => tx.lesson.delete({ where: { id: lessonId } }));
}
