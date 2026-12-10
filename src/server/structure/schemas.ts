import { z } from "zod";
import { optionalId, requiredId, requiredInt, text } from "@/lib/form-fields";

const code = z
  .string()
  .trim()
  .min(1, "Укажите код")
  .max(20, "Код — не длиннее 20 символов")
  .transform((v) => v.toUpperCase());

const maxAdmissionYear = () => new Date().getFullYear() + 1;

export const facultySchema = z.object({
  id: optionalId,
  name: text(200, "Укажите название", "Название — не длиннее 200 символов"),
  code,
});

export const specialtySchema = z.object({
  id: optionalId,
  facultyId: requiredId("Выберите факультет"),
  name: text(200, "Укажите название", "Название — не длиннее 200 символов"),
  code,
});

export const groupSchema = z.object({
  id: optionalId,
  specialtyId: requiredId("Выберите специальность"),
  name: text(50, "Укажите название", "Название — не длиннее 50 символов"),
  // Верхняя граница считается при каждой проверке: сервер может работать и после Нового года.
  admissionYear: requiredInt("Укажите год поступления").refine((y) => y >= 2000 && y <= maxAdmissionYear(), {
    error: () => `Год поступления — от 2000 до ${maxAdmissionYear()}`,
  }),
});

export type FacultyInput = z.output<typeof facultySchema>;
export type SpecialtyInput = z.output<typeof specialtySchema>;
export type GroupInput = z.output<typeof groupSchema>;
