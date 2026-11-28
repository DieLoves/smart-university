import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listSubjects } from "@/server/catalog/queries";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { CurriculaTab } from "./curricula-tab";
import { CurriculaTabs } from "./curricula-tabs";
import { SubjectsSection } from "./subjects-section";

export const metadata: Metadata = { title: "Дисциплины и планы" };

type SearchParams = Promise<{ tab?: string; specialty?: string }>;

export default function CurriculaPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Дисциплины и планы" description="Справочник дисциплин и учебные планы специальностей." />
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<CurriculaSkeleton />}>
        <CurriculaContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CurriculaContent({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const { tab, specialty } = await searchParams;
  // Вкладка по умолчанию — «Дисциплины» (параметра нет).
  const active = tab === "plans" ? "plans" : "subjects";

  // После сохранения действие вызывает revalidatePath("/admin/curricula"), и данные приходят заново.
  return (
    <CurriculaTabs tab={active}>
      {active === "plans" ? <CurriculaTab specialtyParam={specialty} /> : <SubjectsPanel />}
    </CurriculaTabs>
  );
}

async function SubjectsPanel() {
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
