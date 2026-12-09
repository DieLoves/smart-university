export const SU_ERROR_CODES = [
  "SU_NO_ACTOR",
  "SU_FORBIDDEN",
  "SU_NOT_ENROLLED",
  "SU_NOT_COURSE_TEACHER",
  "SU_SCHEDULE_TEACHER_BUSY",
  "SU_SCHEDULE_ROOM_BUSY",
  "SU_SCHEDULE_GROUP_BUSY",
  "SU_EXAM_NOT_OPEN",
  "SU_EXAM_ATTEMPTS_EXCEEDED",
  "SU_EXAM_CLOSED",
  "SU_SAME_GROUP",
  "SU_ALREADY_ARCHIVED",
  "SU_NOT_ARCHIVED",
] as const;

export type SuErrorCode = (typeof SU_ERROR_CODES)[number];

const SU_RE = /\b(SU_[A-Z_]+): ([^\n\r`]*)/;

/** Extracts "SU_*: текст" raised by RAISE EXCEPTION from a Prisma/pg error (and its causes). */
export function parseDbError(e: unknown): { code: SuErrorCode; message: string } | null {
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur instanceof Error && !seen.has(cur)) {
    seen.add(cur);
    const m = SU_RE.exec(cur.message);
    if (m && (SU_ERROR_CODES as readonly string[]).includes(m[1])) {
      return { code: m[1] as SuErrorCode, message: m[2].trim() };
    }
    cur = cur.cause;
  }
  return null;
}
