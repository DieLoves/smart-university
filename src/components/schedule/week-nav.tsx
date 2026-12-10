import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { shiftWeek, weekLabel } from "@/lib/week";
import { buttonVariants } from "@/components/ui/button";

/*
 * Листалка недель: ← неделя →, «Сегодня». Обычные ссылки с ?week=<понедельник>; остальные параметры
 * страницы (вид, выбранная группа) переносятся как есть, пустые не пишутся. «Сегодня» — без week:
 * страница сама берёт текущую неделю.
 */
export function WeekNav({
  week,
  basePath,
  params = {},
}: {
  /** Понедельник показанной недели, YYYY-MM-DD. */
  week: string;
  basePath: string;
  /** Прочие параметры адреса, которые нужно сохранить. */
  params?: Record<string, string | undefined>;
}) {
  function hrefFor(target: string | null) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    if (target) query.set("week", target);
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  }

  const iconLink = buttonVariants({ variant: "outline", size: "icon" });

  return (
    <nav aria-label="Неделя" className="flex flex-wrap items-center gap-2">
      <Link href={hrefFor(shiftWeek(week, -1))} className={iconLink} aria-label="Предыдущая неделя">
        <ChevronLeft aria-hidden />
      </Link>
      <p className="min-w-44 text-center font-medium tabular-nums" aria-live="polite" data-slot="week-label">
        {weekLabel(week)}
      </p>
      <Link href={hrefFor(shiftWeek(week, 1))} className={iconLink} aria-label="Следующая неделя">
        <ChevronRight aria-hidden />
      </Link>
      <Link href={hrefFor(null)} className={buttonVariants({ variant: "outline" })}>
        Сегодня
      </Link>
    </nav>
  );
}
