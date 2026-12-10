"use client";

import { useActionState } from "react";
import { ArrowDown, ArrowUp, Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteQuestionAction, moveQuestionAction } from "@/server/exams/actions";
import { QUESTION_TYPE_LABELS } from "@/server/exams/constants";
import type { ExamForEdit } from "@/server/exams/queries";
import type { FormState } from "@/server/forms";
import { formErrorText } from "@/lib/form-errors";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QuestionDialog } from "./question-editor";

type Question = ExamForEdit["questions"][number];

function MoveButton({ questionId, direction, disabled }: { questionId: number; direction: "up" | "down"; disabled: boolean }) {
  // Порядок меняется молча: страница перерисовывается, а ошибку (БД отказала) показываем уведомлением.
  const [, action, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await moveQuestionAction(prev, formData);
    if (!next.ok) toast.error(formErrorText(next) ?? "Не удалось изменить порядок");
    return next;
  }, {});
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  return (
    <form action={action}>
      <input type="hidden" name="id" value={questionId} />
      <input type="hidden" name="direction" value={direction} />
      <Button
        type="submit"
        variant="ghost"
        size="icon-sm"
        disabled={disabled || pending}
        aria-label={direction === "up" ? "Вверх" : "Вниз"}
      >
        <Icon aria-hidden />
      </Button>
    </form>
  );
}

export function QuestionCard({
  examId,
  question,
  number,
  total,
  readOnly,
}: {
  examId: number;
  question: Question;
  number: number;
  total: number;
  readOnly: boolean;
}) {
  return (
    <Card className="gap-3 px-5 py-4" aria-label={`Вопрос ${number}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            Вопрос {number} · {QUESTION_TYPE_LABELS[question.type]} · баллы: {question.points}
          </p>
          <p className="mt-1 font-medium whitespace-pre-wrap">{question.text}</p>
        </div>
        {readOnly ? null : (
          <div className="flex items-center gap-1">
            <MoveButton questionId={question.questionId} direction="up" disabled={number === 1} />
            <MoveButton questionId={question.questionId} direction="down" disabled={number === total} />
            <QuestionDialog examId={examId} question={question} />
            <ConfirmAction
              trigger={
                <Button variant="ghost" size="sm" className="text-destructive">
                  <Trash2 aria-hidden data-icon="inline-start" />
                  Удалить
                </Button>
              }
              title="Удалить вопрос?"
              description={`Вопрос ${number} и его варианты ответа будут удалены.`}
              confirmLabel="Удалить"
              action={deleteQuestionAction}
              hidden={{ id: String(question.questionId) }}
              destructive
            />
          </div>
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {question.answers.map((a) => (
          <li key={a.answerId} className="flex items-start gap-2 text-sm">
            {a.isCorrect ? (
              <>
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="sr-only">Верный ответ: </span>
              </>
            ) : (
              <span aria-hidden className="mt-0.5 size-4 shrink-0" />
            )}
            <span className={a.isCorrect ? "font-medium" : "text-muted-foreground"}>{a.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
