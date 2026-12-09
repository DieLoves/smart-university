import { z } from "zod";
import { INT4_MAX } from "@/lib/ids";

/** Статусы студента (CHECK students_status_check в БД) и их подписи для интерфейса. */
export const STUDENT_STATUSES = {
  studying: "Учится",
  academic_leave: "Академ. отпуск",
  expelled: "Отчислен",
  graduated: "Выпускник",
} as const;

export type StudentStatus = keyof typeof STUDENT_STATUSES;

export const isStudentStatus = (v: string | undefined): v is StudentStatus =>
  v !== undefined && Object.hasOwn(STUDENT_STATUSES, v);

// Поля приходят из FormData строками. Пустая строка значит «не указано».
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const optionalId = z.preprocess(blankToUndefined, z.coerce.number().int().positive().max(INT4_MAX).optional());

const text = (max: number, empty: string, long: string) => z.string().trim().min(1, empty).max(max, long);

const MIN_ADMISSION_YEAR = 1990;

/** «2005-02-28» из поля type=date → Date (полночь UTC); несуществующие даты вроде 2005-02-31 отвергаем. */
const birthDate = z
  .preprocess(blankToUndefined, z.string({ error: "Укажите дату рождения" }).trim())
  .pipe(
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату рождения")
      .transform((v, ctx) => {
        const d = new Date(`${v}T00:00:00.000Z`);
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
          ctx.addIssue({ code: "custom", message: "Такой даты не существует" });
          return z.NEVER;
        }
        if (v >= new Date().toISOString().slice(0, 10)) {
          ctx.addIssue({ code: "custom", message: "Дата рождения должна быть раньше сегодняшнего дня" });
          return z.NEVER;
        }
        return d;
      }),
  );

export const studentSchema = z
  .object({
    id: optionalId,
    lastName: text(100, "Укажите фамилию", "Фамилия — не длиннее 100 символов"),
    firstName: text(100, "Укажите имя", "Имя — не длиннее 100 символов"),
    middleName: z.preprocess(
      blankToUndefined,
      z.string().trim().max(100, "Отчество — не длиннее 100 символов").optional(),
    ),
    birthDate,
    phone: text(30, "Укажите телефон", "Телефон — не длиннее 30 символов"),
    email: z
      .string()
      .trim()
      .min(1, "Укажите e-mail")
      .max(254, "E-mail — не длиннее 254 символов")
      .pipe(z.email("Введите e-mail в формате name@example.com"))
      .transform((v) => v.toLowerCase()),
    cardNo: text(50, "Укажите номер студбилета", "Номер студбилета — не длиннее 50 символов"),
    // Группа нужна только при создании: у существующего студента её меняет перевод (sp_transfer_student).
    groupId: optionalId,
    admissionYear: z.preprocess(
      blankToUndefined,
      z.coerce
        .number({ error: "Укажите год поступления" })
        .int("Год поступления — целое число")
        .min(MIN_ADMISSION_YEAR, `Год поступления — не раньше ${MIN_ADMISSION_YEAR}`)
        .max(new Date().getFullYear() + 1, "Год поступления не может быть таким поздним"),
    ),
  })
  // when: проверка идёт и тогда, когда другие поля уже с ошибками, — иначе «Выберите группу» всплыла бы
  // только после исправления остальных полей.
  .check(
    z.refine((v) => Boolean(v.id || v.groupId), { path: ["groupId"], error: "Выберите группу", when: () => true }),
  );

export type StudentInput = z.output<typeof studentSchema>;

// Действия карточки: поля скрытые, приходят из FormData строками.
const requiredId = (message: string) => z.coerce.number({ error: message }).int(message).positive(message).max(INT4_MAX, message);

/** Архив и восстановление ждут только id студента. */
export const studentIdSchema = z.object({ id: requiredId("Не выбран студент") });

export const transferSchema = z.object({
  id: requiredId("Не выбран студент"),
  groupId: z.preprocess(blankToUndefined, requiredId("Выберите группу")),
});

export const studentStatusSchema = z.object({
  id: requiredId("Не выбран студент"),
  status: z.enum(Object.keys(STUDENT_STATUSES) as [StudentStatus, ...StudentStatus[]], { error: "Выберите статус" }),
});
