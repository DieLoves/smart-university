import { z } from "zod";
import { INT4_MAX } from "@/lib/ids";

// Поля приходят из FormData строками. Пустая строка значит «не указано», а не 0 — иначе
// z.coerce.number() превратил бы её в ноль.
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Целое из строки формы в пределах min..max; пустое или нечисловое → empty, вне пределов → range. */
const intInRange = (min: number, max: number, empty: string, range: string) =>
  z
    .preprocess(blankToUndefined, z.coerce.number({ error: empty }).int(range))
    .pipe(z.number().min(min, range).max(max, range));

const optionalId = z.preprocess(blankToUndefined, z.coerce.number().int().positive().max(INT4_MAX).optional());

const text = (max: number, empty: string, long: string) => z.string().trim().min(1, empty).max(max, long);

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

/** Совпадает с CHECK curriculum_subjects_control_form_check (миграция 0010). */
export const CONTROL_FORMS = ["экзамен", "зачёт", "дифференцированный зачёт"] as const;

const requiredId = (empty: string) =>
  z.preprocess(blankToUndefined, z.coerce.number({ error: empty }).int(empty).positive(empty).max(INT4_MAX, empty));

export const curriculumSubjectSchema = z.object({
  id: optionalId,
  specialtyId: requiredId("Не выбрана специальность"),
  semesterNo: intInRange(1, 8, "Укажите семестр", "Семестр — от 1 до 8"),
  subjectId: requiredId("Выберите дисциплину"),
  hours: intInRange(1, 1000, "Укажите часы", "Часов — от 1 до 1000"),
  credits: intInRange(1, 30, "Укажите зачётные единицы", "Зачётных единиц — от 1 до 30"),
  controlForm: z.enum(CONTROL_FORMS, { error: "Выберите форму контроля" }),
});

export const deleteSchema = z.object({
  id: z.preprocess(blankToUndefined, z.coerce.number({ error: "Не выбрана запись" }).int().positive("Не выбрана запись").max(INT4_MAX, "Не выбрана запись")),
});

export type SubjectInput = z.output<typeof subjectSchema>;
export type ClassroomInput = z.output<typeof classroomSchema>;
export type CurriculumSubjectInput = z.output<typeof curriculumSubjectSchema>;
