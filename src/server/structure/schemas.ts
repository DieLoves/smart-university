import { z } from "zod";
import { INT4_MAX } from "@/lib/ids";

// Поля приходят из FormData строками. Пустая строка (новый объект без id, невыбранный список,
// пустое поле года) значит «не указано», а не 0 — иначе z.coerce.number() превратил бы её в ноль.
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Целое из строки формы; пустое или нечисловое → message. */
const requiredInt = (message: string) =>
  z.preprocess(blankToUndefined, z.coerce.number({ error: message }).int(message));

/** id записи из скрытого поля или списка: целое больше нуля. */
const requiredId = (message: string) => requiredInt(message).pipe(z.number().positive(message).max(INT4_MAX, message));

/** id в форме «создать или изменить»: нет id — создаём, есть — изменяем. */
const optionalId = z.preprocess(blankToUndefined, z.coerce.number().int().positive().max(INT4_MAX).optional());

const text = (max: number, empty: string, long: string) => z.string().trim().min(1, empty).max(max, long);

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

export const deleteSchema = z.object({ id: requiredId("Не выбрана запись") });

export type FacultyInput = z.output<typeof facultySchema>;
export type SpecialtyInput = z.output<typeof specialtySchema>;
export type GroupInput = z.output<typeof groupSchema>;
