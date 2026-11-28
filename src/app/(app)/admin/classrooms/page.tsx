import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listClassrooms } from "@/server/catalog/queries";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ClassroomsSection } from "./classrooms-section";

export const metadata: Metadata = { title: "Аудитории" };

export default function ClassroomsPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Аудитории" description="Аудитории, корпуса и вместимость." />
      <Suspense fallback={<ClassroomsSkeleton />}>
        <ClassroomsContent />
      </Suspense>
    </div>
  );
}

async function ClassroomsContent() {
  await requireRole("admin");
  // После сохранения действие вызывает revalidatePath("/admin/classrooms"), и список приходит заново.
  const classrooms = await listClassrooms();
  return <ClassroomsSection classrooms={classrooms} />;
}

function ClassroomsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка аудиторий" className="flex flex-col gap-4">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
