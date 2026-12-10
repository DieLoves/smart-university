import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { getCourseRoster, getMyCourse } from "@/server/journal/queries";
import { formatGpa } from "@/lib/format";
import { spInt } from "@/lib/search-params";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { DebtBadge, GradePill } from "@/components/journal/marks";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Студенты курса" };

type Params = Promise<{ id: string }>;

/** Студенты курса преподавателя: средний, посещаемость, итог и долги по этому курсу. */
export default function CourseRosterPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<RosterSkeleton />}>
      <RosterContent params={params} />
    </Suspense>
  );
}

const DEBT_REASONS: Record<string, string> = {
  low_grade: "средний ниже 3",
  low_attendance: "посещаемость ниже 50 %",
  exam_failed: "экзамен не сдан",
};

const percentFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

const COLUMNS = [
  { key: "name", header: "Студент" },
  { key: "card", header: "Зачётка", className: "tabular-nums" },
  { key: "avg", header: "Средний", className: "text-right tabular-nums" },
  { key: "attendance", header: "Посещ.", className: "text-right tabular-nums" },
  { key: "final", header: "Итог", className: "text-center" },
  { key: "debts", header: "Долги" },
];

async function RosterContent({ params }: { params: Params }) {
  const user = await requireRole("teacher");
  const { id: rawId } = await params;
  // «/teacher/courses/abc», чужой или несуществующий курс — страницы нет.
  const id = spInt({ id: rawId }, "id");
  const [course, roster] = id ? await Promise.all([getMyCourse(user.id, id), getCourseRoster(user.id, id)]) : [null, null];
  if (!course || !roster) notFound();

  return (
    <div className="flex flex-col gap-6">
      <Link href="/teacher/courses" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Все курсы
      </Link>
      <PageHeader
        title={course.subject}
        description={`Группа ${course.groupName}, ${course.periodLabel}.`}
        actions={
          <Link href={`/teacher/gradebook?course=${course.courseId}`} className={buttonVariants({ variant: "outline" })}>
            Открыть журнал
          </Link>
        }
      />
      <DataTable
        label={`Студенты: ${course.subject}, ${course.groupName}`}
        columns={COLUMNS}
        rows={roster.map((s) => ({
          id: s.studentId,
          cells: {
            name: <span className="font-medium">{s.fullName}</span>,
            card: s.cardNo,
            avg: s.avg === null ? "—" : formatGpa(s.avg),
            attendance: s.attendancePercent === null ? "—" : `${percentFormat.format(s.attendancePercent)} %`,
            final: s.final === null ? "—" : <GradePill value={s.final} />,
            debts:
              s.debts.length === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <DebtBadge />
                  <span className="text-sm text-muted-foreground">
                    {s.debts.map((reason) => DEBT_REASONS[reason] ?? reason).join(", ")}
                  </span>
                </span>
              ),
          },
        }))}
        empty={
          <EmptyState
            title="В группе нет студентов"
            description="Студенты появятся в курсе, когда администратор зачислит их в группу."
            action={
              <Link href="/teacher/courses" className={buttonVariants({ variant: "outline" })}>
                К моим курсам
              </Link>
            }
          />
        }
      />
    </div>
  );
}

function RosterSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка студентов курса" className="flex flex-col gap-6">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
