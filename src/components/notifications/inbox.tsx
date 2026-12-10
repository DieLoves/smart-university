import { CheckCheck } from "lucide-react";
import { markReadAction } from "@/server/notifications/actions";
import type { InboxItem } from "@/server/notifications/queries";
import { formatDateTime, plural } from "@/lib/format";
import { PAGE_SIZE } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common/empty-state";
import { Pagination } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/*
 * Входящие студента и преподавателя. Серверный компонент: кнопки — обычные формы с серверным
 * действием, работают и без JavaScript; после отметки страница перерисовывается.
 */
export function Inbox({ items, total, unread, page }: { items: InboxItem[]; total: number; unread: number; page: number }) {
  if (total === 0) {
    return <EmptyState title="Уведомлений пока нет" description="Здесь появятся сообщения преподавателей, администрации и системы." />;
  }
  return (
    <section aria-label="Входящие уведомления" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {unread > 0 ? `${unread} ${plural(unread, ["непрочитанное", "непрочитанных", "непрочитанных"])}` : "Все уведомления прочитаны"}
        </p>
        {unread > 0 ? (
          <form action={markReadAction}>
            <input type="hidden" name="id" value="all" />
            <Button type="submit" variant="outline" className="h-9">
              <CheckCheck aria-hidden />
              Отметить все прочитанными
            </Button>
          </form>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((n) => (
          <li
            key={n.id}
            aria-label={`${n.readAt ? "" : "Новое: "}${n.title}`}
            className={cn("rounded-xl border bg-card p-4", n.readAt ? null : "border-primary/40 bg-primary/5")}
          >
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {n.readAt ? null : <Badge>Новое</Badge>}
                  {n.title}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {n.sender ?? "Система"} · {formatDateTime(n.createdAt)}
                </p>
              </div>
              {n.readAt ? null : (
                <form action={markReadAction}>
                  <input type="hidden" name="id" value={n.id} />
                  <Button type="submit" variant="ghost" size="sm" aria-label={`Отметить прочитанным: ${n.title}`}>
                    Прочитано
                  </Button>
                </form>
              )}
            </div>
            <p className="mt-2 whitespace-pre-line break-words text-sm">{n.body}</p>
          </li>
        ))}
      </ul>
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} />
    </section>
  );
}
