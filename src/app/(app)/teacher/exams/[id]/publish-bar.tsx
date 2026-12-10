"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteExamAction, publishExamAction, unpublishExamAction } from "@/server/exams/actions";
import type { ExamStatus } from "@/server/exams/constants";
import type { FormState } from "@/server/forms";
import { formErrorText } from "@/lib/form-errors";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ExamStatusBadge } from "@/components/exams/exam-status-badge";

type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Кнопка публикации или снятия: успех — уведомление, отказ БД («нужен хотя бы один вопрос…») — Alert под панелью. */
function StatusButton({ examId, action, label, variant, disabled, onError }: {
  examId: number;
  action: FormAction;
  label: string;
  variant: "default" | "outline";
  disabled?: boolean;
  onError: (text: string | undefined) => void;
}) {
  const [, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next.ok) toast.success(next.message ?? "Готово");
    onError(next.ok ? undefined : (formErrorText(next) ?? "Не удалось сохранить"));
    return next;
  }, {});
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={examId} />
      <Button type="submit" variant={variant} disabled={disabled || pending}>
        {pending ? <Spinner aria-hidden /> : null}
        {label}
      </Button>
    </form>
  );
}

export function PublishBar({ examId, title, status, hasAttempts }: { examId: number; title: string; status: ExamStatus; hasAttempts: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string>();

  // После удаления страница теста перестаёт существовать: уходим в список.
  const deleteAndLeave: FormAction = async (prev, formData) => {
    const next = await deleteExamAction(prev, formData);
    if (next.ok) router.push("/teacher/exams");
    return next;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="flex items-center gap-3">
          <ExamStatusBadge status={status} />
          <span className="text-sm text-muted-foreground">
            {status === "published" ? "Тест виден студентам группы." : "Черновик: студенты тест не видят."}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status === "draft" ? (
            <StatusButton examId={examId} action={publishExamAction} label="Опубликовать" variant="default" onError={setError} />
          ) : (
            <StatusButton
              examId={examId}
              action={unpublishExamAction}
              label="Снять с публикации"
              variant="outline"
              disabled={hasAttempts}
              onError={setError}
            />
          )}
          <ConfirmAction
            trigger={
              <Button variant="ghost" className="text-destructive">
                <Trash2 aria-hidden data-icon="inline-start" />
                Удалить тест
              </Button>
            }
            title="Удалить тест?"
            description={`Тест «${title}» вместе с вопросами будет удалён. После первой попытки студента удалить его нельзя.`}
            confirmLabel="Удалить"
            action={deleteAndLeave}
            hidden={{ id: String(examId) }}
            destructive
          />
        </div>
      </div>
      {error ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
