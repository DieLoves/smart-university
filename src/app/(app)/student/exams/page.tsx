import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import { listMyExams, type StudentExam } from "@/server/exams/student";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatWindow, percent } from "@/lib/exam-format";
import { PassedBadge } from "@/components/exams/attempt-badges";
import { StartButton } from "@/components/exams/start-button";

export const metadata: Metadata = { title: "Экзамены" };

export default function StudentExamsPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Экзамены"
        description="Тесты и экзамены ваших курсов: время идёт с момента начала, ответы сохраняются сразу."
        actions={
          <Link href="/student/attempts" className={buttonVariants({ variant: "outline" })}>
            История попыток
          </Link>
        }
      />
      <Suspense fallback={<ExamsSkeleton />}>
        <ExamsContent />
      </Suspense>
    </div>
  );
}

const attemptsText = (e: StudentExam) => `${e.attemptsUsed} из ${e.maxAttempts ?? "∞"}`;

const COLUMNS = {
  title: { key: "title", header: "Тест" },
  subject: { key: "subject", header: "Дисциплина" },
  window: { key: "window", header: "Окно" },
  duration: { key: "duration", header: "Время", className: "text-right tabular-nums" },
  attempts: { key: "attempts", header: "Попытки", className: "text-right tabular-nums" },
  best: { key: "best", header: "Лучший, %", className: "text-right tabular-nums" },
  passed: { key: "passed", header: "Итог" },
  action: { key: "action", header: "", className: "w-0" },
};

const SECTIONS = [
  {
    key: "available",
    title: "Доступны сейчас",
    columns: [COLUMNS.title, COLUMNS.subject, COLUMNS.window, COLUMNS.duration, COLUMNS.attempts, COLUMNS.best, COLUMNS.action],
    empty: "Сейчас нет открытых тестов, которые можно пройти.",
  },
  {
    key: "upcoming",
    title: "Скоро откроются",
    columns: [COLUMNS.title, COLUMNS.subject, COLUMNS.window, COLUMNS.duration, COLUMNS.attempts],
    empty: "Запланированных тестов нет.",
  },
  {
    key: "done",
    title: "Завершённые",
    columns: [COLUMNS.title, COLUMNS.subject, COLUMNS.window, COLUMNS.attempts, COLUMNS.best, COLUMNS.passed],
    empty: "Здесь появятся тесты, у которых закрылось окно или закончились попытки.",
  },
] as const;

async function ExamsContent() {
  const user = await requireRole("student");
  const my = await listMyExams(user.id);

  if (!my) {
    return (
      <EmptyState
        title="Тесты недоступны"
        description="Учётная запись не связана с действующей карточкой студента. Обратитесь к администратору."
      />
    );
  }

  return SECTIONS.map((section) => (
    <section key={section.key} aria-labelledby={`exams-${section.key}`} className="flex flex-col gap-3">
      <h2 id={`exams-${section.key}`} className="text-lg font-semibold">
        {section.title}
      </h2>
      <DataTable
        label={section.title}
        columns={[...section.columns]}
        rows={my[section.key].map((e) => ({
          id: e.examId,
          cells: {
            title: (
              <span className="flex flex-col">
                <span className="font-medium">{e.title}</span>
                <span className="text-sm text-muted-foreground">{EXAM_KIND_LABELS[e.kind]}</span>
              </span>
            ),
            subject: e.subject,
            window: <span className="text-sm text-muted-foreground">{formatWindow(e.opensAt, e.closesAt)}</span>,
            duration: `${e.durationMin} мин`,
            attempts: attemptsText(e),
            best: e.bestScore === null ? "—" : percent(e.bestScore),
            passed: <PassedBadge passed={e.passed} />,
            action: <StartButton examId={e.examId} title={e.title} resume={e.inProgressResultId !== null} />,
          },
        }))}
        empty={<p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">{section.empty}</p>}
      />
    </section>
  ));
}

function ExamsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка тестов" className="flex flex-col gap-4">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 rounded-xl" />
    </div>
  );
}
