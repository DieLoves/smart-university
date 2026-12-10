/*
 * Разбор параметров списка из URL (?q=&faculty=&group=&status=&archived=1&page=2).
 * Адресную строку может поменять кто угодно, поэтому всё странное просто отбрасываем:
 * «?page=abc» — первая страница, «?group=7x» — без фильтра по группе.
 */

import { INT4_MAX } from "@/lib/ids";

/** Что приходит странице в `searchParams` (после await). */
export type SP = Record<string, string | string[] | undefined>;

/** Размер страницы во всех списках админки. */
export const PAGE_SIZE = 25;

/** Строка без пробелов по краям; пустая или отсутствующая → undefined. */
export function spString(sp: SP, key: string): string | undefined {
  const value = sp[key];
  // ?q=a&q=b даёт массив — берём первое значение.
  const first = Array.isArray(value) ? value[0] : value;
  const trimmed = first?.trim();
  return trimmed ? trimmed : undefined;
}

/** Только целое число больше нуля (id из фильтра); иначе undefined. */
export function spInt(sp: SP, key: string): number | undefined {
  const value = spString(sp, key);
  if (!value || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= INT4_MAX ? n : undefined;
}

/** Номер страницы: 1, если параметра нет или он не годится. */
export function spPage(sp: SP): number {
  return spInt(sp, "page") ?? 1;
}

/** Номер страницы не дальше последней (после удаления или смены фильтра); пустой список — страница 1. */
export function clampPage(page: number, total: number, pageSize: number): number {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(1, page), last);
}
