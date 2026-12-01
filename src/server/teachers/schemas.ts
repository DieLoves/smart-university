import { z } from "zod";

// Поля приходят из FormData строками. Пустая строка значит «не указано».
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const optionalId = z.preprocess(blankToUndefined, z.coerce.number().int().positive().optional());

const text = (max: number, empty: string, long: string) => z.string().trim().min(1, empty).max(max, long);

export const teacherSchema = z.object({
  id: optionalId,
  lastName: text(100, "Укажите фамилию", "Фамилия — не длиннее 100 символов"),
  firstName: text(100, "Укажите имя", "Имя — не длиннее 100 символов"),
  middleName: z.preprocess(
    blankToUndefined,
    z.string().trim().max(100, "Отчество — не длиннее 100 символов").optional(),
  ),
  email: z
    .string()
    .trim()
    .min(1, "Укажите e-mail")
    .max(254, "E-mail — не длиннее 254 символов")
    .pipe(z.email("Введите e-mail в формате name@example.com"))
    .transform((v) => v.toLowerCase()),
  phone: text(30, "Укажите телефон", "Телефон — не длиннее 30 символов"),
  department: text(200, "Укажите кафедру", "Кафедра — не длиннее 200 символов"),
  position: text(100, "Укажите должность", "Должность — не длиннее 100 символов"),
});

export const deleteSchema = z.object({
  id: z.preprocess(blankToUndefined, z.coerce.number({ error: "Не выбрана запись" }).int().positive("Не выбрана запись")),
});

export type TeacherInput = z.output<typeof teacherSchema>;
