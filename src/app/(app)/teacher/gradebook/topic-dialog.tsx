"use client";

/*
 * Тема занятия: открывается кнопкой-датой в шапке колонки журнала. Преподаватель меняет только тему
 * (перенос занятия — у администратора); это правило проверяет триггер расписания в базе.
 */

import { CircleAlert } from "lucide-react";
import { setLessonTopicAction } from "@/server/journal/actions";
import { FormDialog } from "@/components/common/form-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { GridLesson } from "./gradebook-grid";

export function TopicDialog({ lesson, subject }: { lesson: GridLesson; subject: string }) {
  const prefix = `topic-${lesson.lessonId}`;
  return (
    <FormDialog
      trigger={
        <button
          type="button"
          aria-label={`Тема занятия ${lesson.label}: ${lesson.topic ?? "не задана"}`}
          title={lesson.topic ?? undefined}
          className="mx-auto flex w-full min-w-14 flex-col items-center gap-0.5 rounded-md px-1 py-1 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <time dateTime={lesson.dateTime} className="text-xs font-medium tabular-nums">
            {lesson.header}
          </time>
          <span className={lesson.topic ? "max-w-24 truncate text-xs font-normal text-muted-foreground" : "text-xs font-normal text-muted-foreground/60"}>
            {lesson.topic ?? "тема"}
          </span>
        </button>
      }
      title="Тема занятия"
      description={`«${subject}», ${lesson.label}.`}
      action={setLessonTopicAction}
    >
      {(state) => {
        const lessonError = state.fieldErrors?.lessonId?.[0];
        const topicError = state.fieldErrors?.topic?.[0];
        return (
          <>
            <input type="hidden" name="lessonId" value={lesson.lessonId} />
            {lessonError ? (
              <Alert variant="destructive">
                <CircleAlert aria-hidden />
                <AlertDescription>{lessonError}</AlertDescription>
              </Alert>
            ) : null}
            <Field data-invalid={topicError ? true : undefined}>
              <FieldLabel htmlFor={`${prefix}-topic`}>Тема</FieldLabel>
              <Input
                id={`${prefix}-topic`}
                name="topic"
                autoComplete="off"
                placeholder="Например, «Определённый интеграл»"
                defaultValue={lesson.topic ?? undefined}
                aria-invalid={topicError ? true : undefined}
                aria-describedby={topicError ? `${prefix}-topic-error` : undefined}
              />
              <FieldError id={`${prefix}-topic-error`}>{topicError}</FieldError>
            </Field>
          </>
        );
      }}
    </FormDialog>
  );
}
