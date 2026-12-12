import { z } from "zod";
import { blankToUndefined, requiredId } from "@/lib/form-fields";

/** Активация: студенту — номер студбилета, преподавателю — карточка из списка без учётной записи. */
export const activateSchema = z.object({
  userId: requiredId("Не выбран пользователь"),
  cardNo: z.preprocess(blankToUndefined, z.string().trim().max(50, "Номер — не длиннее 50 символов").optional()),
  teacherId: z.preprocess(blankToUndefined, requiredId("Выберите карточку преподавателя").optional()),
});

export const userStatusSchema = z.object({
  userId: requiredId("Не выбран пользователь"),
  status: z.enum(["active", "blocked"], "Неизвестный статус"),
});

export const userIdSchema = z.object({ userId: requiredId("Не выбран пользователь") });

export type ActivateInput = z.output<typeof activateSchema>;
export type UserStatusInput = z.output<typeof userStatusSchema>;
