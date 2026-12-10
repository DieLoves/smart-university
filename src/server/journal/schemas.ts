import { z } from "zod";
import { blankToUndefined, intInRange, requiredId } from "@/lib/form-fields";
import { ATTENDANCE_STATUSES } from "./constants";

const attendance = z.enum(["none", ...ATTENDANCE_STATUSES], { error: "Выберите отметку посещаемости" });

// Пустое поле оценки значит «оценки нет».
const grade = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.union([
    z.null(),
    intInRange(2, 5, "Оценка — число от 2 до 5", "Оценка — число от 2 до 5").pipe(
      z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    ),
  ]),
);

const comment = z.preprocess(blankToUndefined, z.string().trim().max(500, "Комментарий не длиннее 500 символов").optional());

export const saveCellSchema = z.object({
  courseId: requiredId("Не выбран курс"),
  lessonId: requiredId("Не выбрано занятие"),
  studentId: requiredId("Не выбран студент"),
  attendance,
  grade,
  comment,
});

const topic = z.preprocess(blankToUndefined, z.string().trim().max(200, "Тема не длиннее 200 символов").optional());

export const lessonTopicSchema = z.object({
  lessonId: requiredId("Не выбрано занятие"),
  topic,
});

/** Ячейка журнала, историю которой открыл преподаватель. */
export const cellRefSchema = z.object({
  courseId: requiredId("Не выбран курс"),
  lessonId: requiredId("Не выбрано занятие"),
  studentId: requiredId("Не выбран студент"),
});

export type SaveCellInput = z.output<typeof saveCellSchema>;
export type LessonTopicInput = z.output<typeof lessonTopicSchema>;
