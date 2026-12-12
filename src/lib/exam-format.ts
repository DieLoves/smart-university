import { formatDateTime } from "@/lib/format";

const percentFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

/** Целое число процентов без знака: «73». */
export const percent = (value: number) => percentFormat.format(value);

const pointsFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

/** Баллы до двух знаков без лишних нулей: «3», «0,5», «3,67». */
export const points = (value: number) => pointsFormat.format(value);

/** «10 декабря, 10:00 — 11 декабря, 12:00»; одна граница — «с …» или «до …». */
export function formatWindow(opensAt: Date | null, closesAt: Date | null): string {
  if (opensAt && closesAt) return `${formatDateTime(opensAt)} — ${formatDateTime(closesAt)}`;
  if (opensAt) return `с ${formatDateTime(opensAt)}`;
  if (closesAt) return `до ${formatDateTime(closesAt)}`;
  return "Без ограничений";
}
