import { z } from "zod";
import { blankToUndefined, requiredId } from "@/lib/form-fields";

export const assignmentSchema = z.object({
  teacherId: requiredId("Выберите преподавателя"),
  subjectId: requiredId("Выберите дисциплину"),
  groupId: requiredId("Выберите группу"),
  periodId: requiredId("Выберите семестр"),
  hours: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: "Укажите число часов" })
      .int("Часы — целое число")
      .min(1, "Часов должно быть от 1 до 1000")
      .max(1000, "Часов должно быть от 1 до 1000"),
  ),
});

export const reassignSchema = z.object({
  id: requiredId("Не выбрано назначение"),
  teacherId: requiredId("Выберите преподавателя"),
});

export const deleteAssignmentSchema = z.object({ id: requiredId("Не выбрано назначение") });

export type AssignmentInput = z.output<typeof assignmentSchema>;
