import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listAssignments } from "@/server/assignments/queries";
import { listSubjectsForSelect } from "@/server/catalog/queries";
import { listGroupsForSelect } from "@/server/structure/queries";
import { listTeachersForSelect } from "@/server/teachers/queries";
import { spInt, type SP } from "@/lib/search-params";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AssignmentDialog, DeleteAssignmentButton } from "./assignment-dialog";
import { ReassignDialog } from "./reassign-dialog";

export const metadata: Metadata = { title: "Назначения" };

export default function AssignmentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Назначения"
        description="Кто, какую дисциплину и в какой группе ведёт в семестре."
      />
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<AssignmentsSkeleton />}>
        <AssignmentsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AssignmentsContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const periodId = spInt(sp, "period");
  const groupId = spInt(sp, "group");
  const teacherId = spInt(sp, "teacher");

  const [{ periods, periodId: shown, rows }, teachers, subjects, groups] = await Promise.all([
    listAssignments({ periodId, groupId, teacherId }),
    listTeachersForSelect(),
    listSubjectsForSelect(),
    listGroupsForSelect(),
  ]);

  const toOptions = (list: { id: number; name: string }[]) =>
    list.map((x) => ({ value: String(x.id), label: x.name }));
  const teacherOptions = toOptions(teachers);
  const groupOptions = toOptions(groups);
  const periodOptions = periods.map((p) => ({ value: String(p.id), label: p.label }));
  const filtered = Boolean(groupId || teacherId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <FilterBar
          filters={[
            ...(shown !== null
              ? [{ key: "period", label: "Семестр", options: periodOptions, defaultValue: String(shown) }]
              : []),
            { key: "group", label: "Группа", options: groupOptions },
            { key: "teacher", label: "Преподаватель", options: teacherOptions },
          ]}
        />
        {periods.length > 0 ? (
          <AssignmentDialog
            teachers={teacherOptions}
            subjects={toOptions(subjects)}
            groups={groupOptions}
            periods={periodOptions}
            defaultPeriodId={shown}
            defaultGroupId={groupId}
            defaultTeacherId={teacherId}
          />
        ) : null}
      </div>
      <DataTable
        label="Назначения преподавателей"
        columns={[
          { key: "group", header: "Группа" },
          { key: "subject", header: "Дисциплина" },
          { key: "teacher", header: "Преподаватель", className: "hidden md:table-cell" },
          { key: "hours", header: "Часов", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "lessons", header: "Занятий", className: "hidden text-right tabular-nums lg:table-cell" },
          { key: "students", header: "Студентов", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={rows.map((a) => ({
          id: a.id,
          cells: {
            group: <span className="font-medium">{a.group}</span>,
            subject: (
              <div className="min-w-0 py-1.5 whitespace-normal">
                {a.subject}
                <p className="text-xs text-muted-foreground md:hidden">{a.teacher}</p>
              </div>
            ),
            teacher: (
              <Link
                href={`/admin/teachers/${a.teacherId}`}
                className="whitespace-normal underline-offset-4 hover:underline focus-visible:underline"
              >
                {a.teacher}
              </Link>
            ),
            hours: a.hours,
            lessons: a.lessonsCount,
            students: a.studentsCount,
            actions: (
              <div className="flex justify-end gap-1">
                <ReassignDialog
                  assignment={{ id: a.id, subject: a.subject, group: a.group, teacherId: a.teacherId }}
                  teachers={teacherOptions}
                />
                <DeleteAssignmentButton assignment={{ id: a.id, subject: a.subject, group: a.group }} />
              </div>
            ),
          },
        }))}
        empty={
          filtered ? (
            <EmptyState title="Назначений не нашли" description="Измените фильтры или выберите другой семестр." />
          ) : (
            <EmptyState title="В этом семестре назначений нет" description="Назначьте первую дисциплину группе." />
          )
        }
      />
    </div>
  );
}

function AssignmentsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка назначений" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
