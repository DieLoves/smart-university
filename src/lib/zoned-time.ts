import { APP_TIMEZONE } from "@/lib/format";

/* Местное время APP_TIMEZONE без жёсткого смещения: всё считается через Intl. */

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function localParts(date: Date): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of partsFormat.formatToParts(date)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Местная дата момента: "YYYY-MM-DD". */
export function localDateOf(date: Date): string {
  const p = localParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Местное время момента: "HH:mm". */
export function localTimeOf(date: Date): string {
  const p = localParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Момент (UTC), когда в APP_TIMEZONE на часах дата `date` ("YYYY-MM-DD") и время `time` ("HH:mm"). */
export function zonedTimeToUtc(date: string, time: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (t: number) => {
    const p = localParts(new Date(t));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  };
  // Две итерации хватает и на переходах времени; без DST (Алматы) первая уже точна.
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t);
}
