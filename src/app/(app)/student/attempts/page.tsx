import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listMyAttempts } from "@/server/exams/student";
import { formatDateTime } from "@/lib/format";
import { PAGE_SIZE, clampPage, spPage, type SP } from "@/lib/search-params";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { percent } from "@/app/(app)/teacher/exams/exam-format";
import { AttemptStatusBadge, PassedBadge } from "../exams/attempt-badges";

export const metadata: Metadata = { title: "История попыток" };

export default function StudentAttemptsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="История попыток" description="Все ваши попытки тестов и экзаменов, новые сверху." />
      <Suspense fallback={<AttemptsSkeleton />}>
        <AttemptsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const COLUMNS = [
  { key: "exam", header: "Тест" },
  { key: "subject", header: "Дисциплина", className: "hidden md:table-cell" },
  { key: "no", header: "№", className: "text-right tabular-nums" },
  { key: "started", header: "Начало", className: "tabular-nums" },
  { key: "finished", header: "Конец", className: "hidden tabular-nums sm:table-cell" },
  { key: "status", header: "Статус" },
  { key: "score", header: "Результат, %", className: "text-right tabular-nums" },
  { key: "passed", header: "Итог" },
];

async function AttemptsContent({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole("student");
  const attempts = await listMyAttempts(user.id);
  if (!attempts) {
    return (
      <EmptyState
        title="Карточка студента не привязана"
        description="Попросите администратора связать вашу учётную запись с карточкой студента."
      />
    );
  }

  const page = clampPage(spPage(await searchParams), attempts.length, PAGE_SIZE);
  const rows = attempts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        label="История попыток"
        columns={COLUMNS}
        rows={rows.map((a) => ({
          id: a.resultId,
          cells: {
            exam: (
              <Link href={`/student/exams/attempt/${a.resultId}`} className="font-medium underline-offset-4 hover:underline">
                {a.title}
              </Link>
            ),
            subject: a.subject,
            no: a.attemptNo,
            started: formatDateTime(a.startedAt),
            finished: a.finishedAt ? formatDateTime(a.finishedAt) : "—",
            status: <AttemptStatusBadge status={a.status} />,
            score: a.scorePercent === null ? "—" : percent(a.scorePercent),
            passed: <PassedBadge passed={a.passed} />,
          },
        }))}
        empty={
          <EmptyState
            title="Попыток пока нет"
            description="Начните тест в разделе «Экзамены» — попытка появится здесь."
            action={
              <Link href="/student/exams" className={buttonVariants({ variant: "outline" })}>
                К экзаменам
              </Link>
            }
          />
        }
      />
      <Pagination page={page} total={attempts.length} pageSize={PAGE_SIZE} />
    </div>
  );
}

function AttemptsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка попыток" className="flex flex-col gap-4">
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
