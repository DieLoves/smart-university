import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Actor, RoleCode } from "@/server/db";
import { requireRole } from "@/server/auth/session";
import { fieldErrorsOf, rawForm, writeErrorState, type WriteOperation, type FormState } from "@/server/forms";

/*
 * Общий путь любой записи из админки (создать / изменить / удалить / архивировать):
 *   1) только нужная роль: requireRole(role) — чужую роль уводит на её кабинет;
 *   2) zod-проверка формы — ошибки под полями;
 *   3) run() пишет в БД (внутри — withActor(actor, …), чтобы триггеры видели актора);
 *   4) revalidatePath() — страница перерисуется с новыми данными в том же ответе, без перезагрузки;
 *   5) ошибки БД (SU_*, UNIQUE, FK, CHECK) → сообщение формы (см. writeErrorState).
 *
 * Пример серверного действия:
 *   export async function createFacultyAction(_prev: FormState, formData: FormData) {
 *     return roleAction("admin", {
 *       operation: "save",
 *       schema: facultySchema,
 *       formData,
 *       run: async (actor, data) => {
 *         await withActor(actor, (tx) => tx.faculty.create({ data }));
 *       },
 *       success: "Факультет добавлен",
 *       unique: { faculties_code_key: { field: "code", message: "Код уже занят" } },
 *       revalidate: ["/admin/faculties"],
 *     });
 *   }
 */
export type RoleActionOptions<S extends z.ZodType> = {
  schema: S;
  formData: FormData;
  /** Пишет в БД. Может вернуть свой текст для уведомления вместо success. */
  run: (actor: Actor, data: z.output<S>) => Promise<string | void>;
  success: string;
  /** Что делает действие: от этого зависит текст при нарушении внешнего ключа. */
  operation: WriteOperation;
  unique?: Parameters<typeof writeErrorState>[1];
  revalidate: string[];
};

export async function roleAction<S extends z.ZodType>(role: RoleCode, opts: RoleActionOptions<S>): Promise<FormState> {
  // Вне try: redirect() из requireRole — это «исключение»-переход, его нельзя перехватывать.
  const user = await requireRole(role);

  const parsed = opts.schema.safeParse(rawForm(opts.formData));
  if (!parsed.success) return fieldErrorsOf(parsed.error);

  let message: string | void;
  try {
    message = await opts.run({ userId: user.id, role }, parsed.data);
  } catch (e) {
    return writeErrorState(e, opts.unique, { operation: opts.operation });
  }

  for (const path of opts.revalidate) revalidatePath(path);
  return { ok: true, message: message ?? opts.success };
}

export const teacherAction = <S extends z.ZodType>(opts: RoleActionOptions<S>) => roleAction("teacher", opts);
export const studentAction = <S extends z.ZodType>(opts: RoleActionOptions<S>) => roleAction("student", opts);
