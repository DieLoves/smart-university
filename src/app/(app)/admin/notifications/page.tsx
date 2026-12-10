import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listGroupsForSelect } from "@/server/structure/queries";
import { PageHeader } from "@/components/common/page-header";
import { BroadcastNotificationForm } from "@/components/notifications/send-form";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Рассылка уведомлений" };

export default function AdminNotificationsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Рассылка уведомлений"
        description="Сообщение всем студентам, преподавателям, группе или одному пользователю. Оно появится во входящих получателей."
      />
      <Suspense fallback={<Skeleton className="h-80 max-w-xl rounded-xl" />}>
        <AdminSend />
      </Suspense>
    </div>
  );
}

async function AdminSend() {
  await requireRole("admin");
  const groups = await listGroupsForSelect();
  return (
<BroadcastNotificationForm groups={groups.map((g) => ({ value: String(g.id), label: g.name }))} />
  );
}
