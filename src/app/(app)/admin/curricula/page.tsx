import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listSubjects } from "@/server/catalog/queries";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SubjectsSection } from "./subjects-section";

export const metadata: Metadata = { title: "Дисциплины и планы" };

export default function CurriculaPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Дисциплины и планы" description="Справочник дисциплин и учебные планы специальностей." />
      <Suspense fallback={<CurriculaSkeleton />}>
        <CurriculaContent />
      </Suspense>
    </div>
  );
}

async function CurriculaContent() {
  await requireRole("admin");
  // После сохранения действие вызывает revalidatePath("/admin/curricula"), и список приходит заново.
  const subjects = await listSubjects();
  return <SubjectsSection subjects={subjects} />;
}

function CurriculaSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка дисциплин" className="flex flex-col gap-4">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
