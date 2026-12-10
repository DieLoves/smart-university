import { Suspense } from "react";
import type { Metadata } from "next";
import type { SP } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { MySchedule, MyScheduleSkeleton } from "@/components/schedule/my-schedule";

export const metadata: Metadata = { title: "Моё расписание" };

export default function TeacherSchedulePage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Моё расписание" description="Ваши занятия по неделям." />
      <Suspense fallback={<MyScheduleSkeleton />}>
        <MySchedule role="teacher" basePath="/teacher/schedule" searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
