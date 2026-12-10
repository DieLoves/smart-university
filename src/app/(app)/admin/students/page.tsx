import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { listFacultiesForSelect, listGroupsForSelect } from "@/server/structure/queries";
import { listStudents } from "@/server/students/queries";
import { STUDENT_STATUSES, isStudentStatus, type StudentStatus } from "@/server/students/constants";
import { PAGE_SIZE, spInt, spString, spPage, type SP } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StudentDialog } from "./student-dialog";

export const metadata: Metadata = { title: "Студенты" };

/*
 * Эталон страницы-списка админки: состояние (?q=&faculty=&group=&status=&archived=1&page=2) лежит
 * в адресной строке, страница читает его из searchParams и просит данные у listStudents.
 * Остальные списки (назначения, пользователи, журнал) устроены так же.
 */
export default function StudentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader title="Студенты" />}>
        <StudentsHeader />
      </Suspense>
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<StudentsSkeleton />}>
        <StudentsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const DESCRIPTION = "Список студентов: поиск, фильтры, добавление.";

/** Кнопка «Добавить» ждёт список групп, поэтому заголовок в своём Suspense. */
async function StudentsHeader() {
  await requireRole("admin");
  const groups = await listGroupsForSelect();
  return <PageHeader title="Студенты" description={DESCRIPTION} actions={<StudentDialog groups={groups} />} />;
}

async function StudentsContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const q = spString(sp, "q");
  const facultyId = spInt(sp, "faculty");
  const groupId = spInt(sp, "group");
  const statusParam = spString(sp, "status");
  const status = isStudentStatus(statusParam) ? statusParam : undefined;
  const archived = spString(sp, "archived") === "1";

  const [faculties, allGroups] = await Promise.all([listFacultiesForSelect(), listGroupsForSelect()]);
  // Выбран факультет — в фильтре только его группы.
  const groups = facultyId ? allGroups.filter((g) => g.facultyId === facultyId) : allGroups;

  // Сменили факультет, а группа осталась от прежнего: фильтр «группа» показал бы пустое значение.
  // Убираем её из адреса.
  if (groupId && !groups.some((g) => g.id === groupId)) {
    const next = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    next.delete("group");
    next.delete("page");
    const query = next.toString();
    redirect(query ? `/admin/students?${query}` : "/admin/students");
  }

  // listStudents сама приводит страницу за последней к последней (clampPage) и возвращает её номер.
  const { rows, total, page } = await listStudents({ q, facultyId, groupId, status, archived, page: spPage(sp) });
  const filtered = Boolean(q || facultyId || groupId || status);

  // Ссылка-переключатель «Архив»: остальные фильтры сохраняем, страницу сбрасываем.
  const toggle = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  toggle.delete("page");
  if (archived) toggle.delete("archived");
  else toggle.set("archived", "1");
  const toggleQuery = toggle.toString();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <FilterBar
          search={{ placeholder: "ФИО или № студбилета" }}
          filters={[
            { key: "faculty", label: "Факультет", options: faculties.map((f) => ({ value: String(f.id), label: f.name })) },
            { key: "group", label: "Группа", options: groups.map((g) => ({ value: String(g.id), label: g.name })) },
            {
              key: "status",
              label: "Статус",
              options: Object.entries(STUDENT_STATUSES).map(([value, label]) => ({ value, label })),
            },
          ]}
        />
        <Link
          href={toggleQuery ? `/admin/students?${toggleQuery}` : "/admin/students"}
          aria-current={archived ? "true" : undefined}
          className={cn(buttonVariants({ variant: archived ? "secondary" : "outline" }), "h-9")}
        >
          <Archive aria-hidden data-icon="inline-start" />
          Архив
        </Link>
      </div>
      <DataTable
        label="Студенты"
        columns={[
          { key: "name", header: "Студент" },
          { key: "card", header: "№ студбилета", className: "hidden sm:table-cell" },
          { key: "group", header: "Группа", className: "hidden md:table-cell" },
          { key: "faculty", header: "Факультет", className: "hidden xl:table-cell" },
          { key: "status", header: "Статус" },
        ]}
        rows={rows.map((s) => ({
          id: s.id,
          cells: {
            name: (
              <div className="min-w-0 py-1.5 whitespace-normal">
                <Link
                  href={`/admin/students/${s.id}`}
                  className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                >
                  {s.fullName}
                </Link>
                <p className="text-xs text-muted-foreground sm:hidden">{s.cardNo}</p>
                <p className="text-xs text-muted-foreground md:hidden">{s.groupName}</p>
              </div>
            ),
            card: <span className="tabular-nums">{s.cardNo}</span>,
            group: s.groupName,
            faculty: <span className="whitespace-normal text-muted-foreground">{s.facultyName}</span>,
            status: <StatusBadge status={s.status} archived={s.isArchived} />,
          },
        }))}
        empty={
          filtered ? (
            <EmptyState title="Никого не нашли" description="Измените запрос или снимите фильтры." />
          ) : archived ? (
            <EmptyState title="Архив пуст" description="Сюда попадают студенты, отправленные в архив." />
          ) : (
            <EmptyState title="Студентов пока нет" description="Добавьте первого студента." />
          )
        }
      />
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} />
    </div>
  );
}

function StatusBadge({ status, archived }: { status: StudentStatus; archived: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge variant={status === "studying" ? "secondary" : status === "expelled" ? "destructive" : "outline"}>
        {STUDENT_STATUSES[status]}
      </Badge>
      {archived ? <Badge variant="outline">В архиве</Badge> : null}
    </div>
  );
}

function StudentsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка студентов" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
