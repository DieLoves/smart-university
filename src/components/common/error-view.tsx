"use client";

/*
 * Экран «что-то пошло не так» для error.tsx и global-error.tsx. Показывает одинаковый русский текст,
 * кнопку повтора (retry() заново рисует сегмент) и ссылку на главную. Подробности ошибки
 * пользователю не показываем: в проде они всё равно скрыты, id для поиска в логах — digest.
 */

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <TriangleAlert aria-hidden className="size-10 text-destructive" />
      <h1 className="text-xl font-semibold">Что-то пошло не так</h1>
      <p className="text-sm text-muted-foreground">
        Страницу не удалось показать. Это может быть временный сбой: попробуйте ещё раз или вернитесь на главную.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => retry()} className={cn(buttonVariants())}>
          Попробовать снова
        </button>
        {/* Обычная ссылка, а не <Link>: после сбоя нужна полная перезагрузка, а не клиентский переход. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={cn(buttonVariants({ variant: "outline" }))}>
          На главную
        </a>
      </div>
    </div>
  );
}
