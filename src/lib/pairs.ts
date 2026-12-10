import { localTimeOf, zonedTimeToUtc } from "@/lib/zoned-time";

/** Pair grid (local time, Asia/Almaty): [start, end] of five pairs a day. */
export const PAIRS: readonly [string, string][] = [
  ["09:00", "10:30"],
  ["10:40", "12:10"],
  ["12:50", "14:20"],
  ["14:30", "16:00"],
  ["16:10", "17:40"],
];

/** Номер пары (с нуля) по местному времени начала занятия; null — вне сетки. */
export function pairOf(startsAt: Date): number | null {
  const time = localTimeOf(startsAt);
  const i = PAIRS.findIndex(([from]) => from === time);
  return i === -1 ? null : i;
}

/** Начало и конец пары `pair` (с нуля) в день `date` ("YYYY-MM-DD", местный). */
export function pairRange(date: string, pair: number): { startsAt: Date; endsAt: Date } {
  const slot = PAIRS[pair];
  if (!slot) throw new RangeError(`Нет пары с номером ${pair}`);
  return { startsAt: zonedTimeToUtc(date, slot[0]), endsAt: zonedTimeToUtc(date, slot[1]) };
}
