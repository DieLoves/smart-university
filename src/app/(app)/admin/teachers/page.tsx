import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listTeachers } from "@/server/teachers/queries";
import { PAGE_SIZE, clampPage, spPage, spString, type SP } from "@/lib/search-params";
import { plural } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteTeacherButton, TeacherDialog } from "./teacher-dialog";

export const metadata: Metadata = { title: "Преподаватели" };

export default function TeachersPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Преподаватели"
        description="Кафедры, должности и нагрузка преподавателей."
        actions={<TeacherDialog />}
      />
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<TeachersSkeleton />}>
        <TeachersContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function TeachersContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const q = spString(sp, "q");
  const department = spString(sp, "department");

  let page = spPage(sp);
  let result = await listTeachers({ q, department, page });
  // Страница за последней (удалили строку, сменили ссылку) — показываем последнюю.
  const clamped = clampPage(page, result.total, PAGE_SIZE);
  if (clamped !== page) {
    page = clamped;
    result = await listTeachers({ q, department, page });
  }
  const { rows, total, departments } = result;
  const filtered = Boolean(q || department);

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        search={{ placeholder: "Поиск по ФИО или e-mail" }}
        filters={[
          { key: "department", label: "Кафедра", options: departments.map((d) => ({ value: d, label: d })) },
        ]}
      />
      <DataTable
        label="Преподаватели"
        columns={[
          { key: "name", header: "Преподаватель" },
          { key: "department", header: "Кафедра", className: "hidden md:table-cell" },
          { key: "position", header: "Должность", className: "hidden lg:table-cell" },
          { key: "email", header: "E-mail", className: "hidden xl:table-cell" },
          { key: "courses", header: "Курсов", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "account", header: "Учётная запись", className: "hidden sm:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={rows.map((t) => ({
          id: t.id,
          cells: {
            name: (
              <div className="min-w-0 py-1.5 whitespace-normal">
                <Link
                  href={`/admin/teachers/${t.id}`}
                  className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                >
                  {t.fullName}
                </Link>
                <p className="text-xs text-muted-foreground md:hidden">{t.department}</p>
                <p className="text-xs text-muted-foreground sm:hidden">
                  {t.coursesCount} {plural(t.coursesCount, ["курс", "курса", "курсов"])}
                </p>
              </div>
            ),
            department: <span className="whitespace-normal">{t.department}</span>,
            position: t.position,
            email: <span className="text-muted-foreground">{t.email}</span>,
            courses: t.coursesCount,
            account: t.hasAccount ? <Badge variant="secondary">Есть</Badge> : <Badge variant="outline">Нет</Badge>,
            actions: (
              <div className="flex justify-end gap-1">
                <DeleteTeacherButton teacher={{ id: t.id, fullName: t.fullName }} />
              </div>
            ),
          },
        }))}
        empty={
          filtered ? (
            <EmptyState title="Никого не нашли" description="Измените запрос или снимите фильтр по кафедре." />
          ) : (
            <EmptyState title="Преподавателей пока нет" description="Добавьте первого преподавателя." />
          )
        }
      />
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} />
    </div>
  );
}

function TeachersSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка преподавателей" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
