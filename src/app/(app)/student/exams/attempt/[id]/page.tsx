import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleDashed, CircleMinus, CircleX, type LucideIcon } from "lucide-react";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import { getAttempt, type Attempt, type AttemptQuestion } from "@/server/exams/student";
import { formatDateTime } from "@/lib/format";
import { spInt } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { percent, points } from "@/lib/exam-format";
import { plural } from "@/lib/format";
import { AttemptStatusBadge, PassedBadge } from "@/components/exams/attempt-badges";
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
      <Link href={`/student/courses/${attempt.courseId}`} className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← К курсу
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

type Outcome = "right" | "partial" | "wrong" | "skipped";

const OUTCOME: Record<Outcome, { label: string; icon: LucideIcon; className: string }> = {
  right: { label: "Верно", icon: CircleCheck, className: "text-grade-5" },
  partial: { label: "Частично", icon: CircleDashed, className: "text-grade-3" },
  wrong: { label: "Неверно", icon: CircleX, className: "text-grade-2" },
  skipped: { label: "Нет ответа", icon: CircleMinus, className: "text-muted-foreground" },
};

function outcomeOf(q: AttemptQuestion, answered: boolean): Outcome {
  const earned = q.earned ?? 0;
  if (!answered) return "skipped";
  if (earned >= q.points) return "right";
  return earned > 0 ? "partial" : "wrong";
}

const pointsOf = (got: number, max: number) => `${points(got)} из ${max} ${plural(max, ["балла", "баллов", "баллов"])}`;

function AttemptResult({ attempt }: { attempt: Attempt }) {
  const rows = attempt.questions.map((q) => ({ q, outcome: outcomeOf(q, Boolean(attempt.selected[q.questionId]?.length)) }));
  const maxPoints = attempt.questions.reduce((sum, q) => sum + q.points, 0);
  const gotPoints = attempt.questions.reduce((sum, q) => sum + (q.earned ?? 0), 0);
  const right = rows.filter((r) => r.outcome === "right").length;
  const partial = rows.filter((r) => r.outcome === "partial").length;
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
        <dt className="text-muted-foreground">Баллы</dt>
        <dd>{pointsOf(gotPoints, maxPoints)}</dd>
        <dt className="text-muted-foreground">Верно</dt>
        <dd>
          {right} из {attempt.questions.length} {plural(attempt.questions.length, ["вопроса", "вопросов", "вопросов"])}
          {partial > 0 ? `, частично ${partial}` : null}
        </dd>
        <dt className="text-muted-foreground">Проходной балл</dt>
        <dd>{attempt.passPercent} %</dd>
        <dt className="text-muted-foreground">Начало</dt>
        <dd>{formatDateTime(attempt.startedAt)}</dd>
        <dt className="text-muted-foreground">Конец</dt>
        <dd>{attempt.finishedAt ? formatDateTime(attempt.finishedAt) : "—"}</dd>
      </dl>

      <section aria-labelledby="review-heading" className="flex flex-col gap-2">
        <h3 id="review-heading" className="text-sm font-semibold">
          Разбор по вопросам
        </h3>
        <ol aria-labelledby="review-heading" className="divide-y rounded-lg border">
          {rows.map(({ q, outcome }, i) => {
            const { label, icon: Icon, className } = OUTCOME[outcome];
            return (
              <li key={q.questionId} className="flex items-start gap-3 px-3 py-2 text-sm">
                <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${className}`} />
                <span className="min-w-0 flex-1">
                  <span className="text-muted-foreground">{i + 1}.</span> {q.text}
                </span>
                <span className="shrink-0 text-right">
                  <span className={className}>{label}</span>
                  <span className="text-muted-foreground tabular-nums"> · {pointsOf(q.earned ?? 0, q.points)}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground">
          В вопросах с несколькими ответами каждый верный вариант даёт свою долю балла, а каждый неверный её снимает.
        </p>
      </section>

      {attempt.kind === "exam" ? (
        <p className="text-sm text-muted-foreground">Итоговая оценка по курсу выставляется по лучшей попытке экзамена.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Link href={`/student/courses/${attempt.courseId}`} className={buttonVariants()}>
          К курсу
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
