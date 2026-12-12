import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { getExamForEdit, getExamResults, listCopyTargets } from "@/server/exams/queries";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import { localDateOf, localTimeOf } from "@/lib/zoned-time";
import { spInt, spString, type SP } from "@/lib/search-params";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EditExamDialog, type ExamFormValues } from "../exam-dialog";
import { formatWindow } from "@/lib/exam-format";
import { CopyExamDialog } from "./copy-dialog";
import { ExamTabs, type ExamTabId } from "./exam-tabs";
import { PublishBar } from "./publish-bar";
import { QuestionCard } from "./question-card";
import { QuestionDialog } from "./question-editor";
import { ResultsTab } from "./results-tab";

export const metadata: Metadata = { title: "Конструктор теста" };

type Params = Promise<{ id: string }>;

export default function ExamBuilderPage({ params, searchParams }: { params: Params; searchParams: Promise<SP> }) {
  return (
    <Suspense fallback={<BuilderSkeleton />}>
      <BuilderContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Момент → значение поля datetime-local ("YYYY-MM-DDTHH:mm", местное время). */
const toLocalInput = (d: Date | null) => (d ? `${localDateOf(d)}T${localTimeOf(d)}` : "");

async function BuilderContent({ params, searchParams }: { params: Params; searchParams: Promise<SP> }) {
  const user = await requireRole("teacher");
  const { id: rawId } = await params;
  const sp = await searchParams;
  const id = spInt({ id: rawId }, "id");
  const [exam, targets] = id ? await Promise.all([getExamForEdit(user.id, id), listCopyTargets(user.id, id)]) : [null, null];
  if (!exam) notFound();

  const tab: ExamTabId = spString(sp, "tab") === "results" ? "results" : "questions";
  const values: ExamFormValues = {
    examId: exam.examId,
    courseId: exam.courseId,
    kind: exam.kind,
    title: exam.title,
    description: exam.description,
    opensAt: toLocalInput(exam.opensAt),
    closesAt: toLocalInput(exam.closesAt),
    durationMin: exam.durationMin,
    maxAttempts: exam.maxAttempts,
    passPercent: exam.passPercent,
  };

  return (
    <div className="flex flex-col gap-6">
      <Link href="/teacher/exams" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Все тесты
      </Link>
      <PageHeader
        title={exam.title}
        description={
          <>
            {EXAM_KIND_LABELS[exam.kind]} · {exam.subject}, группа {exam.groupName}
            <br />
            {exam.durationMin} мин · проходной {exam.passPercent} % · попыток: {exam.maxAttempts ?? "без лимита"} ·{" "}
            {formatWindow(exam.opensAt, exam.closesAt)}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {targets && targets.length > 0 ? <CopyExamDialog examId={exam.examId} targets={targets} /> : null}
            <EditExamDialog values={values} />
          </div>
        }
      />
      <PublishBar examId={exam.examId} title={exam.title} status={exam.status} hasAttempts={exam.hasAttempts} />
      <ExamTabs tab={tab}>{tab === "results" ? <ResultsPanel userId={user.id} examId={exam.examId} /> : <QuestionsPanel exam={exam} />}</ExamTabs>
    </div>
  );
}

function QuestionsPanel({ exam }: { exam: NonNullable<Awaited<ReturnType<typeof getExamForEdit>>> }) {
  // БД не даёт менять вопросы после первой попытки (0005) и пока тест опубликован (0015).
  const lock = exam.hasAttempts
    ? "По тесту уже есть попытки — вопросы менять нельзя"
    : exam.status === "published"
      ? "Тест опубликован — чтобы изменить вопросы, снимите его с публикации"
      : null;
  const readOnly = lock !== null;
  return (
    <div className="flex flex-col gap-4">
      {lock ? (
        <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">{lock}</p>
      ) : (
        <div>
          <QuestionDialog examId={exam.examId} />
        </div>
      )}
      {exam.questions.length === 0 ? (
        <EmptyState title="Вопросов пока нет" description="Добавьте вопросы: опубликовать можно тест хотя бы с одним вопросом и верным ответом." />
      ) : (
        <ol className="flex flex-col gap-3">
          {exam.questions.map((q, i) => (
            <li key={q.questionId}>
              <QuestionCard examId={exam.examId} question={q} number={i + 1} total={exam.questions.length} readOnly={readOnly} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

async function ResultsPanel({ userId, examId }: { userId: number; examId: number }) {
  const results = await getExamResults(userId, examId);
  if (!results) notFound();
  return <ResultsTab results={results} />;
}

function BuilderSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка конструктора" className="flex flex-col gap-6">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
