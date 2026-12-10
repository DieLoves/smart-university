import { z } from "zod";
import { CONTROL_FORMS } from "./constants";
import { intInRange, optionalId, requiredId, text } from "@/lib/form-fields";

export const subjectSchema = z.object({
  id: optionalId,
  name: text(200, "Укажите название", "Название — не длиннее 200 символов"),
  code: z
    .string()
    .trim()
    .min(1, "Укажите код")
    .max(20, "Код — не длиннее 20 символов")
    .transform((v) => v.toUpperCase()),
  credits: intInRange(1, 30, "Укажите зачётные единицы", "Зачётных единиц — от 1 до 30"),
  hours: intInRange(1, 1000, "Укажите часы", "Часов — от 1 до 1000"),
});

export const classroomSchema = z.object({
  id: optionalId,
  name: text(50, "Укажите название", "Название — не длиннее 50 символов"),
  building: text(100, "Укажите корпус", "Корпус — не длиннее 100 символов"),
  capacity: intInRange(1, 1000, "Укажите вместимость", "Вместимость — от 1 до 1000"),
});

export const curriculumSubjectSchema = z.object({
  id: optionalId,
  specialtyId: requiredId("Не выбрана специальность"),
  semesterNo: intInRange(1, 8, "Укажите семестр", "Семестр — от 1 до 8"),
  subjectId: requiredId("Выберите дисциплину"),
  hours: intInRange(1, 1000, "Укажите часы", "Часов — от 1 до 1000"),
  credits: intInRange(1, 30, "Укажите зачётные единицы", "Зачётных единиц — от 1 до 30"),
  controlForm: z.enum(CONTROL_FORMS, { error: "Выберите форму контроля" }),
});

export type SubjectInput = z.output<typeof subjectSchema>;
export type ClassroomInput = z.output<typeof classroomSchema>;
export type CurriculumSubjectInput = z.output<typeof curriculumSubjectSchema>;
