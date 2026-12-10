import Link from "next/link";
import { Bell } from "lucide-react";
import { getCurrentUser } from "@/server/auth/session";
import { countUnread } from "@/server/notifications/queries";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/** Колокольчик в шапке студента и преподавателя: ссылка на входящие и число непрочитанных. */
export async function NotificationBell() {
  const user = await getCurrentUser();
  if (!user || (user.role !== "student" && user.role !== "teacher")) return null;
  const unread = await countUnread(user.id);
  const label = unread > 0 ? `Уведомления: ${unread} ${plural(unread, ["непрочитанное", "непрочитанных", "непрочитанных"])}` : "Уведомления";
  return (
    <Link href={`/${user.role}/notifications`} aria-label={label} title={label} className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "relative size-9")}>
      <Bell aria-hidden />
      {unread > 0 ? (
        <span aria-hidden className="absolute -top-0.5 -right-0.5 grid min-w-4.5 place-items-center rounded-full bg-primary px-1 text-[10px] leading-4.5 font-semibold text-primary-foreground tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
