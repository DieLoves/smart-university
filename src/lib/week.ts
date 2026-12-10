import { localDateOf } from "@/lib/zoned-time";

/* Неделя — понедельник "YYYY-MM-DD" в APP_TIMEZONE. Даты считаются как «календарные» через UTC. */

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Строка — настоящая календарная дата YYYY-MM-DD (31 февраля — нет). */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && fromMs(ms) === value;
}

export function addDays(date: string, delta: number): string {
  return fromMs(toMs(date) + delta * DAY_MS);
}

function mondayOf(date: string): string {
  const weekday = (new Date(toMs(date)).getUTCDay() + 6) % 7; // понедельник = 0
  return addDays(date, -weekday);
}

/** Понедельник недели из ?week=…; пусто или мусор — текущая неделя (по местной дате `now`). */
export function parseWeek(param: string | undefined, now: Date = new Date()): string {
  const day = param && isIsoDate(param) ? param : localDateOf(now);
  return mondayOf(day);
}

/** Пн–Сб недели. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 6 }, (_, i) => addDays(monday, i));
}

export function shiftWeek(monday: string, delta: number): string {
  return addDays(monday, delta * 7);
}

const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

/** «8–14 декабря 2026»; на стыке месяцев и лет — полные даты концов. */
export function weekLabel(monday: string): string {
  const [y1, m1, d1] = monday.split("-").map(Number);
  const [y2, m2, d2] = addDays(monday, 6).split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${MONTHS[m2 - 1]} ${y2}`;
  if (y1 === y2) return `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
  return `${d1} ${MONTHS[m1 - 1]} ${y1} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
}
