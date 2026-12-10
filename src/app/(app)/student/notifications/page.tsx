import { Suspense } from "react";
import type { Metadata } from "next";
import type { SP } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { InboxSkeleton, MyInbox } from "@/components/notifications/my-inbox";

export const metadata: Metadata = { title: "Уведомления" };

export default function StudentNotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Уведомления" description="Сообщения преподавателей, администрации и системы (например, о низком среднем балле)." />
      <Suspense fallback={<InboxSkeleton />}>
        <MyInbox role="student" searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
