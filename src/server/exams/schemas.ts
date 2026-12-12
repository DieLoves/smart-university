import { z } from "zod";
import { blankToUndefined, deleteSchema, intInRange, optionalId, requiredId, text } from "@/lib/form-fields";
import { INT4_MAX } from "@/lib/ids";
import { isIsoDate } from "@/lib/week";
import { zonedTimeToUtc } from "@/lib/zoned-time";
import { EXAM_KINDS, EXAM_LIMITS, QUESTION_TYPES } from "./constants";

/**
 * Момент из поля datetime-local ("YYYY-MM-DDTHH:mm", местное время APP_TIMEZONE) → Date.
 * Пусто → undefined (границы окна необязательны).
 */
const moment = (message: string) =>
  z.preprocess(
    blankToUndefined,
    z
      .string({ error: message })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, message)
      .refine((v) => isIsoDate(v.slice(0, 10)), message)
      .transform((v) => zonedTimeToUtc(v.slice(0, 10), v.slice(11)))
      .optional(),
  );

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max, `Не длиннее ${max} символов`).optional());

const { durationMin, passPercent, maxAttempts, answers: answerLimits, points } = EXAM_LIMITS;

export const saveExamSchema = z
  .object({
    examId: optionalId,
    courseId: requiredId("Выберите курс"),
    kind: z.enum(EXAM_KINDS, { error: "Выберите вид" }),
    title: text(200, "Укажите название", "Название не длиннее 200 символов"),
    description: optionalText(2000),
    opensAt: moment("Укажите дату и время начала"),
    closesAt: moment("Укажите дату и время окончания"),
    durationMin: intInRange(durationMin.min, durationMin.max, "Укажите длительность в минутах", `Длительность — от ${durationMin.min} до ${durationMin.max} минут`),
    maxAttempts: z.preprocess(
      blankToUndefined,
      intInRange(maxAttempts.min, maxAttempts.max, "Число попыток — целое число", `Попыток — от ${maxAttempts.min} до ${maxAttempts.max}`).optional(),
    ),
    passPercent: intInRange(passPercent.min, passPercent.max, "Укажите проходной процент", `Проходной процент — от ${passPercent.min} до ${passPercent.max}`),
  })
  .refine((v) => !v.opensAt || !v.closesAt || v.closesAt > v.opensAt, {
    path: ["closesAt"],
    message: "Окончание должно быть позже начала",
  })
  // Экзамен строгий (CHECK exams_exam_strict_check): окно и число попыток обязательны. Здесь — только подсказка под полем.
  .superRefine((v, ctx) => {
    if (v.kind !== "exam") return;
    const need: [keyof typeof v, string][] = [
      ["opensAt", "Для экзамена укажите начало"],
      ["closesAt", "Для экзамена укажите окончание"],
      ["maxAttempts", "Для экзамена укажите число попыток"],
    ];
    for (const [field, message] of need) if (v[field] === undefined) ctx.addIssue({ code: "custom", path: [field], message });
  });

const CHECKED = new Set(["on", "true", "1"]);

/**
 * Повторяющиеся поля формы `answers.N.text` / `answers.N.isCorrect` → массив answers по возрастанию N.
 * Строки с пустым текстом отбрасываются (пустое поле варианта значит «варианта нет»);
 * галочка у чекбокса приходит как "on" и отсутствует, если не отмечена.
 */
function collectAnswers(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const form = raw as Record<string, unknown>;
  const rows = new Map<number, { text?: unknown; isCorrect: boolean }>();
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(form)) {
    const m = /^answers\.(\d+)\.(text|isCorrect)$/.exec(key);
    if (!m) {
      rest[key] = value;
      continue;
    }
    const row = rows.get(Number(m[1])) ?? { isCorrect: false };
    if (m[2] === "text") row.text = value;
    else row.isCorrect = value === true || (typeof value === "string" && CHECKED.has(value));
    rows.set(Number(m[1]), row);
  }
  if (rows.size === 0 && Array.isArray(form.answers)) return raw; // уже массив (вызов не из формы)
  const answers = [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row)
    .filter((row) => typeof row.text !== "string" || row.text.trim() !== "");
  return { ...rest, answers };
}

const answer = z.object({
  text: text(500, "Заполните вариант ответа", "Ответ не длиннее 500 символов"),
  isCorrect: z.boolean(),
});

export const saveQuestionSchema = z.preprocess(
  collectAnswers,
  z
    .object({
      examId: requiredId("Не выбран тест"),
      questionId: optionalId,
      text: text(2000, "Введите текст вопроса", "Вопрос не длиннее 2000 символов"),
      type: z.enum(QUESTION_TYPES, { error: "Выберите тип вопроса" }),
      points: intInRange(points.min, points.max, "Укажите баллы", `Баллы — от ${points.min} до ${points.max}`),
      answers: z
        .array(answer)
        .min(answerLimits.min, `Нужно от ${answerLimits.min} до ${answerLimits.max} вариантов ответа`)
        .max(answerLimits.max, `Нужно от ${answerLimits.min} до ${answerLimits.max} вариантов ответа`),
    })
    .superRefine((v, ctx) => {
      const correct = v.answers.filter((a) => a.isCorrect).length;
      if (v.type === "single" && correct !== 1) {
        ctx.addIssue({ code: "custom", path: ["answers"], message: "В вопросе с одним ответом отметьте ровно один верный вариант" });
      } else if (v.type === "multiple" && correct < 1) {
        ctx.addIssue({ code: "custom", path: ["answers"], message: "Отметьте хотя бы один верный вариант" });
      }
    }),
);

export const questionIdSchema = deleteSchema;
export const examIdSchema = deleteSchema;

export const moveQuestionSchema = z.object({
  id: requiredId("Не выбран вопрос"),
  direction: z.enum(["up", "down"], { error: "Не указано направление" }),
});

// ---------------------------------------------------------------- студент: прохождение

/** Начать (или продолжить) попытку теста. */
export const startExamSchema = z.object({ examId: requiredId("Не выбран тест") });

/** Завершить попытку. */
export const attemptIdSchema = z.object({ resultId: requiredId("Не выбрана попытка") });

/**
 * Выбор по одному вопросу целиком: answerIds — id вариантов через запятую ("12,15"), пусто — ответ
 * снят. FormData приходит в rawForm как объект, где повторяющееся поле теряет значения, поэтому список
 * передаётся одной строкой. Повторы отбрасываются.
 */
export const saveAnswerSchema = z.object({
  resultId: requiredId("Не выбрана попытка"),
  questionId: requiredId("Не выбран вопрос"),
  answerIds: z
    .string({ error: "Не выбран ответ" })
    .trim()
    .regex(/^(\d+(,\d+)*)?$/, "Не выбран ответ")
    .transform((v) => [...new Set(v === "" ? [] : v.split(",").map(Number))])
    .pipe(z.array(z.number().int().positive().max(INT4_MAX, "Не выбран ответ")).max(answerLimits.max, "Слишком много ответов")),
});

/**
 * Копирование теста в другие курсы (0019): courseIds — id курсов через запятую ("12,15"), как answerIds:
 * rawForm теряет повторяющиеся поля. Повторы отбрасываются.
 */
export const copyExamSchema = z.object({
  examId: requiredId("Не выбран тест"),
  courseIds: z
    .string({ error: "Выберите хотя бы одну группу" })
    .trim()
    .regex(/^\d+(,\d+)*$/, "Выберите хотя бы одну группу")
    .transform((v) => [...new Set(v.split(",").map(Number))])
    .pipe(z.array(z.number().int().positive().max(INT4_MAX, "Выберите хотя бы одну группу")).min(1, "Выберите хотя бы одну группу")),
});

export type SaveAnswerInput = z.output<typeof saveAnswerSchema>;
export type CopyExamInput = z.output<typeof copyExamSchema>;
export type SaveExamInput = z.output<typeof saveExamSchema>;
export type SaveQuestionInput = z.output<typeof saveQuestionSchema>;
export type MoveDirection = z.output<typeof moveQuestionSchema>["direction"];
