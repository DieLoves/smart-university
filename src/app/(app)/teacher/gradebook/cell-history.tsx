"use client";

/*
 * Вкладка «История» диалога ячейки: кто и когда менял оценку и посещаемость. Загружается, когда
 * вкладку открыли (панель неактивной вкладки не смонтирована), — каждый раз свежая. Чужой курс
 * сервер не отдаст: преподаватель берётся из сессии.
 */

import { useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { cellHistoryAction, type CellHistoryResult } from "@/server/journal/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";

export function CellHistory({ courseId, lessonId, studentId }: { courseId: number; lessonId: number; studentId: number }) {
  const [result, setResult] = useState<CellHistoryResult | null>(null);

  useEffect(() => {
    let current = true;
    cellHistoryAction({ courseId, lessonId, studentId })
      .then((r) => current && setResult(r))
      .catch(() => current && setResult({ ok: false, message: "Не удалось загрузить историю. Попробуйте ещё раз." }));
    return () => {
      current = false;
    };
  }, [courseId, lessonId, studentId]);

  if (!result) {
    return (
      <p aria-busy="true" className="flex items-center gap-2 py-4 text-muted-foreground">
        <Spinner aria-hidden />
        Загружаем историю…
      </p>
    );
  }
  if (!result.ok) {
    return (
      <Alert variant="destructive">
        <CircleAlert aria-hidden />
        <AlertDescription>{result.message}</AlertDescription>
      </Alert>
    );
  }
  if (result.entries.length === 0) {
    return <p className="py-4 text-muted-foreground">Изменений пока нет: ячейку ещё не заполняли.</p>;
  }
  return (
    <ol aria-label="История изменений" className="flex flex-col divide-y">
      {result.entries.map((e, i) => (
        <li key={i} className="flex flex-col gap-0.5 py-2.5 first:pt-0">
          <p>{e.text}</p>
          <p className="text-xs text-muted-foreground">
            {e.at}
            {e.actor ? ` · ${e.actor}` : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}
