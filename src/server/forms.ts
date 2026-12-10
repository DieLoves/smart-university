import "server-only";
import { z } from "zod";
import { parseDbError } from "./db-errors";

/** Что любое серверное действие возвращает своей форме (useActionState). */
export type FormState = {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string[]>;
};

/** Ошибки zod → сообщения под полями: { code: ["Обязательное поле"], … }. */
export const fieldErrorsOf = (error: z.ZodError): FormState => ({
  ok: false,
  fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]>,
});

/** FormData → обычный объект для schema.safeParse. */
export const rawForm = (formData: FormData): Record<string, FormDataEntryValue> => Object.fromEntries(formData);

/**
 * Правило сервиса (не БД), нарушение которого показывается под конкретным полем, например
 * «Статус не изменился». writeErrorState превращает его в fieldErrors.
 */
export class FieldRuleError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "FieldRuleError";
  }
}

type UniqueMap = Record<string, { field: string; message: string }>;

/** Коды ошибок PostgreSQL для ограничений, которые превращаем в сообщения формы. */
const PG_UNIQUE = "23505";
const PG_FOREIGN_KEY = "23503";
const PG_CHECK = "23514";
const PRISMA_TO_PG: Record<string, string> = { P2002: PG_UNIQUE, P2003: PG_FOREIGN_KEY };

type ConstraintError = { code: string; constraint?: string; columns: string[] };

/**
 * Достаёт нарушенное ограничение из ошибки Prisma (с драйвер-адаптером pg исходная ошибка pg лежит
 * в meta.driverAdapterError.cause) или из «сырой» ошибки pg. null — это не нарушение ограничения.
 */
function constraintErrorOf(e: unknown): ConstraintError | null {
  if (!(e instanceof Error)) return null;
  const err = e as Error & { code?: unknown; constraint?: unknown; meta?: Record<string, unknown> };
  const cause = (err.meta?.driverAdapterError as { cause?: Record<string, unknown> } | undefined)?.cause;
  const pgCode = String(cause?.originalCode ?? PRISMA_TO_PG[String(err.code)] ?? err.code ?? "");
  if (![PG_UNIQUE, PG_FOREIGN_KEY, PG_CHECK].includes(pgCode)) return null;

  const { index, fields } = (cause?.constraint ?? {}) as { index?: string; fields?: string[] };
  const fromMessage = /constraint "([^"]+)"/.exec(String(cause?.originalMessage ?? err.message))?.[1];
  const target = err.meta?.target;
  return {
    code: pgCode,
    constraint: index ?? (typeof err.constraint === "string" ? err.constraint : undefined) ?? fromMessage,
    columns: fields ?? (Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : []),
  };
}

/** Что делала запись: от этого зависит текст при нарушении внешнего ключа. */
export type WriteOperation = "save" | "delete";

const FK_MESSAGES: Record<WriteOperation, string> = {
  delete: "Нельзя удалить: есть связанные записи",
  save: "Связанная запись не найдена — обновите страницу",
};

/**
 * Неудачная запись → FormState. Правила из БД (SU_*: текст), «запись не найдена» (P2025) и нарушения
 * UNIQUE, FK, CHECK становятся сообщениями; всё остальное — настоящая авария, её пробрасываем дальше.
 * unique: имя ограничения (или колонка) → под каким полем какое сообщение, например
 * { faculties_code_key: { field: "code", message: "Код уже занят" } }.
 * options.operation: при удалении FK значит «есть связанные записи», при создании/изменении —
 * «связанной записи уже нет» (её удалили, пока форма была открыта); по умолчанию — удаление.
 */
export function writeErrorState(
  e: unknown,
  unique: UniqueMap = {},
  options: { operation?: WriteOperation } = {},
): FormState {
  if (e instanceof FieldRuleError) return { ok: false, fieldErrors: { [e.field]: [e.message] } };
  const su = parseDbError(e);
  if (su) return { ok: false, message: su.message };
  // P2025: update/delete не нашли строку — её удалили, пока страница была открыта.
  if (e instanceof Error && (e as { code?: unknown }).code === "P2025") {
    return { ok: false, message: "Запись не найдена: возможно, её уже удалили. Обновите страницу." };
  }

  const c = constraintErrorOf(e);
  if (!c) throw e;

  if (c.code === PG_UNIQUE) {
    const hit = (c.constraint && unique[c.constraint]) || c.columns.map((col) => unique[col]).find(Boolean);
    if (hit) return { ok: false, fieldErrors: { [hit.field]: [hit.message] } };
    return { ok: false, message: "Такая запись уже есть" };
  }
  if (c.code === PG_FOREIGN_KEY) return { ok: false, message: FK_MESSAGES[options.operation ?? "delete"] };
  return { ok: false, message: "Значение вне допустимого диапазона" };
}
