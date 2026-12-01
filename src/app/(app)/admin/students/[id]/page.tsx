import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { listGroupsForSelect } from "@/server/structure/queries";
import { getStudentCard } from "@/server/students/queries";
import { spInt } from "@/lib/search-params";
import { Skeleton } from "@/components/ui/skeleton";
import { StudentCardView } from "./student-card-view";

export const metadata: Metadata = { title: "Карточка студента" };

type Params = Promise<{ id: string }>;

/*
 * Серверная часть карточки готова: страница читает студента и список групп и отдаёт их блоку
 * StudentCardView — его делает пользователь (задание F02, docs/tasks/F02-student-card.md).
 * params — промис: его читают внутри Suspense, как и searchParams в списках.
 */
export default function StudentPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<StudentSkeleton />}>
      <StudentContent params={params} />
    </Suspense>
  );
}

async function StudentContent({ params }: { params: Params }) {
  await requireRole("admin");
  const { id: rawId } = await params;
  // «/admin/students/abc» и «/admin/students/0» — такого студента нет.
  const id = spInt({ id: rawId }, "id");
  const card = id ? await getStudentCard(id) : null;
  if (!card) notFound();
  const groups = await listGroupsForSelect();

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/students" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Все студенты
      </Link>
      <StudentCardView card={card} groups={groups} />
    </div>
  );
}

function StudentSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка карточки" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}
