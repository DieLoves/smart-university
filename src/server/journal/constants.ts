/*
 * Значения посещаемости и их подписи в журнале. Отдельно от schemas.ts (zod) и queries.ts (server-only),
 * чтобы их могли импортировать и клиентские компоненты журнала.
 */

/** Совпадает с CHECK attendance.status (без «не отмечено»: тогда строки attendance нет). */
export const ATTENDANCE_STATUSES = ["present", "absent", "late", "excused"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** Подписи посещаемости в журнале и истории. */
export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "+",
  absent: "н",
  late: "оп",
  excused: "у",
};
