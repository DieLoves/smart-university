"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { plural } from "@/lib/format";

/** «12:05» или «1:02:05». */
function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** Текст для скринридера: меняется раз в минуту, последняя минута — «Осталась 1 минута». */
function minutesText(ms: number): string {
  if (ms <= 0) return "Время вышло";
  const min = Math.ceil(ms / 60_000);
  return `${plural(min, ["Осталась", "Осталось", "Осталось"])} ${min} ${plural(min, ["минута", "минуты", "минут"])}`;
}

/**
 * Обратный отсчёт попытки. remainingMs считает сервер по часам БД, а здесь от него отсчитываются только
 * промежутки времени (Date.now() − момент получения), поэтому неверные часы браузера не мешают, а
 * перезагрузка страницы не сбрасывает время. На нуле один раз вызывает onExpire.
 *
 * Назад/вперёд: Next (cacheComponents) держит ушедшую страницу скрытой в <Activity> и при возврате
 * показывает её с теми же props, а эффекты создаёт заново. Поэтому момент окончания хранится в ref (он
 * переживает скрытие) и пересчитывается только для нового remainingMs (свежие данные с сервера). А при
 * каждом показе — и при повторном монтаже из кеша, где ref уже пуст, — resync() спрашивает у сервера
 * настоящий остаток (null — не менять).
 */
export function Timer({
  remainingMs,
  onExpire,
  resync,
}: {
  remainingMs: number;
  onExpire: () => void;
  resync: () => Promise<number | null>;
}) {
  const [left, setLeft] = useState(remainingMs);
  const expireRef = useRef(onExpire);
  const resyncRef = useRef(resync);
  useEffect(() => {
    expireRef.current = onExpire;
    resyncRef.current = resync;
  });
  const endsAt = useRef<number | null>(null);
  const anchoredFor = useRef<number | null>(null);

  useEffect(() => {
    if (endsAt.current === null || anchoredFor.current !== remainingMs) {
      endsAt.current = Date.now() + remainingMs;
      anchoredFor.current = remainingMs;
    }
    let fired = false;
    const tick = () => {
      const next = Math.max(0, (endsAt.current ?? 0) - Date.now());
      setLeft(next);
      if (next === 0 && !fired) {
        fired = true;
        clearInterval(id);
        expireRef.current();
      }
    };
    const id = setInterval(tick, 500);
    resyncRef
      .current()
      .then((ms) => {
        if (ms !== null) endsAt.current = Date.now() + ms;
      })
      .catch(() => {}); // нет связи — считаем от прежнего якоря, дедлайн всё равно проверяет БД
    return () => clearInterval(id);
  }, [remainingMs]);

  const lastMinute = left <= 60_000;
  return (
    <div className="flex flex-col items-end">
      <span className="text-sm text-muted-foreground">Осталось</span>
      <span
        role="timer"
        className={cn("font-display text-2xl font-semibold tabular-nums", lastMinute && "text-destructive")}
      >
        {clock(left)}
      </span>
      {/* Объявляется раз в минуту (и за минуту до конца), а не каждую секунду. */}
      <span aria-live="polite" className="sr-only">
        {minutesText(left)}
      </span>
    </div>
  );
}
