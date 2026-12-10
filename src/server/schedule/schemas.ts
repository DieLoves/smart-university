import { z } from "zod";
import { blankToUndefined, intInRange, requiredId } from "@/lib/form-fields";
import { PAIRS } from "@/lib/pairs";
import { isIsoDate } from "@/lib/week";

const date = z
  .string({ error: "Укажите дату" })
  .trim()
  .refine(isIsoDate, "Укажите дату");

const pair = intInRange(0, PAIRS.length - 1, "Выберите пару", "Выберите пару");

const topic = z.preprocess(
  blankToUndefined,
  z.string().trim().max(200, "Тема не длиннее 200 символов").optional(),
);

export const createLessonSchema = z.object({
  courseId: requiredId("Выберите курс"),
  classroomId: requiredId("Выберите аудиторию"),
  date,
  pair,
  topic,
});

export const updateLessonSchema = z.object({
  lessonId: requiredId("Не выбрано занятие"),
  classroomId: requiredId("Выберите аудиторию"),
  date,
  pair,
  topic,
});

export const deleteLessonSchema = z.object({ id: requiredId("Не выбрано занятие") });

export type CreateLessonInput = z.output<typeof createLessonSchema>;
export type UpdateLessonInput = z.output<typeof updateLessonSchema>;
