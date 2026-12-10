import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listTeacherGroups } from "@/server/notifications/queries";
import type { SP } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { InboxSkeleton, MyInbox } from "@/components/notifications/my-inbox";
import { GroupNotificationForm } from "@/components/notifications/send-form";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Уведомления" };

export default function TeacherNotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Уведомления" description="Сообщение студентам своей группы и ваши входящие." />
      <section aria-labelledby="send-heading" className="flex flex-col gap-4">
        <h2 id="send-heading" className="text-lg font-semibold">
          Уведомить группу
        </h2>
        <Suspense fallback={<Skeleton className="h-72 max-w-xl rounded-xl" />}>
          <TeacherSend />
        </Suspense>
      </section>
      <section aria-labelledby="inbox-heading" className="flex flex-col gap-4">
        <h2 id="inbox-heading" className="text-lg font-semibold">
          Входящие
        </h2>
        <Suspense fallback={<InboxSkeleton />}>
          <MyInbox role="teacher" searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}

async function TeacherSend() {
  const user = await requireRole("teacher");
  const groups = await listTeacherGroups(user.id);
  return (
<GroupNotificationForm groups={groups.map((g) => ({ value: String(g.id), label: g.name }))} />
  );
}
