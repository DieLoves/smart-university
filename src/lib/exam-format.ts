import { formatDateTime } from "@/lib/format";

const percentFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

/** Целое число процентов без знака: «73». */
export const percent = (value: number) => percentFormat.format(value);

/** «10 декабря, 10:00 — 11 декабря, 12:00»; одна граница — «с …» или «до …». */
export function formatWindow(opensAt: Date | null, closesAt: Date | null): string {
  if (opensAt && closesAt) return `${formatDateTime(opensAt)} — ${formatDateTime(closesAt)}`;
  if (opensAt) return `с ${formatDateTime(opensAt)}`;
  if (closesAt) return `до ${formatDateTime(closesAt)}`;
  return "Без ограничений";
}
