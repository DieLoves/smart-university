import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import { getAttempt, type Attempt } from "@/server/exams/student";
import { formatDateTime } from "@/lib/format";
import { spInt } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { percent } from "@/app/(app)/teacher/exams/exam-format";
import { AttemptStatusBadge, PassedBadge } from "../../attempt-badges";
import { AttemptForm } from "./attempt-form";

export const metadata: Metadata = { title: "Попытка" };

type Params = Promise<{ id: string }>;

export default function AttemptPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<AttemptSkeleton />}>
      <AttemptContent params={params} />
    </Suspense>
  );
}

async function AttemptContent({ params }: { params: Params }) {
  const user = await requireRole("student");
  const { id: rawId } = await params;
  const id = spInt({ id: rawId }, "id");
  // Чужая или несуществующая попытка → «не найдена»; просроченная закрывается здесь же (getAttempt).
  const attempt = id ? await getAttempt(user.id, id) : null;
  if (!attempt) notFound();

  return (
    <div className="flex flex-col gap-6">
      <Link href="/student/exams" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Все экзамены
      </Link>
      <PageHeader
        title={attempt.title}
        description={
          <>
            {EXAM_KIND_LABELS[attempt.kind]} · {attempt.subject} · попытка {attempt.attemptNo} · проходной {attempt.passPercent} %
          </>
        }
      />
      {attempt.status === "in_progress" ? (
        <AttemptForm
          key={attempt.resultId}
          resultId={attempt.resultId}
          questions={attempt.questions}
          initialSelected={attempt.selected}
          remainingMs={attempt.remainingMs}
        />
      ) : (
        <AttemptResult attempt={attempt} />
      )}
    </div>
  );
}

function AttemptResult({ attempt }: { attempt: Attempt }) {
  const answered = attempt.questions.filter((q) => attempt.selected[q.questionId]?.length).length;
  return (
    <Card className="gap-4 px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="result-heading" className="text-lg font-semibold">
          Результат
        </h2>
        <div className="flex items-center gap-2">
          <AttemptStatusBadge status={attempt.status} />
          <PassedBadge passed={attempt.passed} />
        </div>
      </div>
      <p className="font-display text-4xl font-semibold tabular-nums">
        {attempt.scorePercent === null ? "—" : `${percent(attempt.scorePercent)} %`}
      </p>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Проходной балл</dt>
        <dd>{attempt.passPercent} %</dd>
        <dt className="text-muted-foreground">Отвечено</dt>
        <dd>
          {answered} из {attempt.questions.length}
        </dd>
        <dt className="text-muted-foreground">Начало</dt>
        <dd>{formatDateTime(attempt.startedAt)}</dd>
        <dt className="text-muted-foreground">Конец</dt>
        <dd>{attempt.finishedAt ? formatDateTime(attempt.finishedAt) : "—"}</dd>
      </dl>
      {attempt.kind === "exam" ? (
        <p className="text-sm text-muted-foreground">Итоговая оценка по курсу выставляется по лучшей попытке экзамена.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Link href="/student/attempts" className={buttonVariants()}>
          История попыток
        </Link>
        <Link href="/student/exams" className={buttonVariants({ variant: "outline" })}>
          К экзаменам
        </Link>
      </div>
    </Card>
  );
}

function AttemptSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка попытки" className="flex flex-col gap-6">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-16 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
