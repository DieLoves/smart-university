import { Suspense } from "react";
import type { Metadata } from "next";
import type { SP } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { MySchedule, MyScheduleSkeleton } from "@/components/schedule/my-schedule";

export const metadata: Metadata = { title: "Расписание" };

export default function StudentSchedulePage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Расписание" description="Занятия вашей группы по неделям." />
      <Suspense fallback={<MyScheduleSkeleton />}>
        <MySchedule role="student" basePath="/student/schedule" searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
