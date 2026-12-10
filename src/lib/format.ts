/**
 * Display formatting. Times are stored as timestamptz and always shown in APP_TIMEZONE
 * (Asia/Almaty by default), whatever the time zone of the server or the browser.
 * Server-side only: APP_TIMEZONE is not exposed to the browser.
 */
export const APP_TIMEZONE = process.env.APP_TIMEZONE || "Asia/Almaty";

const timeFormat = new Intl.DateTimeFormat("ru-RU", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const dateTimeFormat = new Intl.DateTimeFormat("ru-RU", {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

const dayMonthFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: APP_TIMEZONE, day: "numeric", month: "long" });
const shortDateFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: APP_TIMEZONE, day: "2-digit", month: "2-digit" });

const gpaFormat = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat("ru-RU");

export const formatTime = (date: Date) => timeFormat.format(date);
export const formatDateTime = (date: Date) => dateTimeFormat.format(date);
/** «3 декабря». */
export const formatDayMonth = (date: Date) => dayMonthFormat.format(date);
/** «03.12» — заголовок колонки журнала. */
export const formatShortDate = (date: Date) => shortDateFormat.format(date);
export const formatGpa = (gpa: number) => gpaFormat.format(gpa);
export const formatCount = (n: number) => countFormat.format(n);

const pluralRules = new Intl.PluralRules("ru-RU");

/** Russian plural form: plural(3, ["группа", "группы", "групп"]) → "группы". */
export function plural(n: number, [one, few, many]: [string, string, string]): string {
  const rule = pluralRules.select(n);
  return rule === "one" ? one : rule === "few" ? few : many;
}
