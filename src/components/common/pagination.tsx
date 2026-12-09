"use client";

/*
 * Переключатель страниц списка. Это обычные ссылки (<Link>), а не кнопки: страницу можно открыть в
 * новой вкладке, а остальные параметры (поиск, фильтры) переносятся в ссылку как есть.
 * Как и FilterBar, читает URL через useSearchParams — на странице его оборачивают в <Suspense>.
 */

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

type PaginationProps = {
  /** Текущая страница (уже приведённая clampPage). */
  page: number;
  /** Сколько всего записей подходит под фильтр. */
  total: number;
  pageSize: number;
};

export function Pagination({ page, total, pageSize }: PaginationProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;

  // Ссылка на страницу n с теми же фильтрами. Первая страница — без ?page=1 (пустых параметров не пишем).
  function hrefFor(n: number) {
    const next = new URLSearchParams(searchParams.toString());
    if (n > 1) next.set("page", String(n));
    else next.delete("page");
    const query = next.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const linkClass = buttonVariants({ variant: "outline", size: "sm" });

  return (
    <nav aria-label="Страницы списка" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground tabular-nums">
        {from}–{to} из {total}
      </p>
      <div className="flex items-center gap-2">
        {/* На крайних страницах кнопка видна, но неактивна: раскладка не прыгает. */}
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={linkClass}>
            <ChevronLeft aria-hidden />
            Назад
          </Link>
        ) : (
          <span role="link" aria-disabled="true" className={cn(linkClass, "pointer-events-none opacity-50")}>
            <ChevronLeft aria-hidden />
            Назад
          </span>
        )}
        <span className="tabular-nums">
          Стр. {page} из {pages}
        </span>
        {page < pages ? (
          <Link href={hrefFor(page + 1)} className={linkClass}>
            Вперёд
            <ChevronRight aria-hidden />
          </Link>
        ) : (
          <span role="link" aria-disabled="true" className={cn(linkClass, "pointer-events-none opacity-50")}>
            Вперёд
            <ChevronRight aria-hidden />
          </span>
        )}
      </div>
    </nav>
  );
}
