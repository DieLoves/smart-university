import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { getStructure } from "@/server/structure/queries";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { FacultiesSection } from "./faculties-section";
import { SpecialtiesSection } from "./specialties-section";

export const metadata: Metadata = { title: "Структура" };

export default function StructurePage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Структура" description="Факультеты, их специальности и учебные группы." />
      {/* С Cache Components чтение БД — «динамическая» часть страницы: она живёт внутри Suspense,
          а заголовок показывается сразу. */}
      <Suspense fallback={<StructureSkeleton />}>
        <StructureContent />
      </Suspense>
    </div>
  );
}

async function StructureContent() {
  await requireRole("admin");
  // Одно дерево на оба блока. После любого сохранения действие вызывает
  // revalidatePath("/admin/structure"), и этот компонент перерисовывается с новыми данными
  // в том же ответе сервера — без перезагрузки страницы.
  const faculties = await getStructure();

  return (
    <>
      <FacultiesSection faculties={faculties} />
      <SpecialtiesSection faculties={faculties} />
    </>
  );
}

function StructureSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка структуры" className="flex flex-col gap-4">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
