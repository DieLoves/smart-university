import { requireRole } from "@/server/auth/session";
import { listMyNotifications } from "@/server/notifications/queries";
import { spPage, type SP } from "@/lib/search-params";
import { Skeleton } from "@/components/ui/skeleton";
import { Inbox } from "./inbox";

/** Входящие текущего пользователя (студента или преподавателя); страница — из ?page=. */
export async function MyInbox({ role, searchParams }: { role: "student" | "teacher"; searchParams: Promise<SP> }) {
  const [user, sp] = await Promise.all([requireRole(role), searchParams]);
  const data = await listMyNotifications(user.id, spPage(sp));
  return <Inbox {...data} />;
}

export function InboxSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка уведомлений" className="flex flex-col gap-2">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-24 rounded-xl" />
    </div>
  );
}
