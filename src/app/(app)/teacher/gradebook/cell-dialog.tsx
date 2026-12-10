"use client";

/*
 * Диалог ячейки журнала: вкладка «Отметка» (посещаемость, оценка, комментарий) и вкладка «История».
 * Права проверяет база (преподаватель курса, студент записан), преподавателя берёт из сессии сервер.
 *
 * Комментарий один на ячейку и хранится при оценке, а без оценки — при отметке посещаемости
 * (src/server/journal/service.ts). Без того и другого ему негде храниться, поэтому поле выключено
 * и под ним написано, что сделать.
 */

import { useState, type RefObject } from "react";
import { CircleAlert } from "lucide-react";
import { saveCellAction } from "@/server/journal/actions";
import type { GradebookCell } from "@/server/journal/queries";
import type { FormState } from "@/server/forms";
import { DialogForm } from "@/components/common/form-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { CellHistory } from "./cell-history";

export type CellTarget = {
  courseId: number;
  studentId: number;
  studentName: string;
  lessonId: number;
  lessonLabel: string;
  topic: string | null;
  cell: GradebookCell | null;
};

const ATTENDANCE_OPTIONS = [
  { value: "present", label: "Был" },
  { value: "absent", label: "Нет (н)" },
  { value: "late", label: "Опоздал (оп)" },
  { value: "excused", label: "Уважит. (у)" },
  { value: "none", label: "Не отмечено" },
];

// «—» — оценки нет: пустое значение, сервер понимает его как «снять оценку».
const GRADE_OPTIONS = [
  { value: "", label: "—", hint: "без оценки" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5" },
];

export function CellDialog({
  target,
  open,
  onOpenChange,
  returnFocus,
}: {
  target: CellTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={returnFocus} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {target ? (
          <>
            <DialogHeader>
              <DialogTitle>{target.studentName}</DialogTitle>
              <DialogDescription>
                {target.lessonLabel}
                {target.topic ? ` · ${target.topic}` : ""}
              </DialogDescription>
            </DialogHeader>
            {/* key: другая ячейка — новая форма, выбор и ошибка прошлой ячейки не переносятся. */}
            <Tabs key={`${target.studentId}:${target.lessonId}`} defaultValue="mark">
              <TabsList className="w-full">
                <TabsTrigger value="mark">Отметка</TabsTrigger>
                <TabsTrigger value="history">История</TabsTrigger>
              </TabsList>
              {/* keepMounted: переход на «Историю» и обратно не стирает то, что уже выбрано в форме. */}
              <TabsContent value="mark" keepMounted className="pt-3">
                <DialogForm action={saveCellAction} submitLabel="Сохранить" onDone={() => onOpenChange(false)}>
                  {(state) => <CellFields target={target} state={state} />}
                </DialogForm>
              </TabsContent>
              <TabsContent value="history" className="pt-3">
                <CellHistory courseId={target.courseId} lessonId={target.lessonId} studentId={target.studentId} />
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CellFields({ target, state }: { target: CellTarget; state: FormState }) {
  const { cell } = target;
  const [attendance, setAttendance] = useState<string>(cell?.attendance ?? "none");
  const [grade, setGrade] = useState<string>(cell?.grade ? String(cell.grade) : "");
  const error = (name: string) => state.fieldErrors?.[name]?.[0];
  // Скрытые id не видны под полями: их ошибки («Занятие не относится к этому курсу») — общим сообщением.
  const idError = error("lessonId") ?? error("studentId") ?? error("courseId");
  const commentDisabled = attendance === "none" && grade === "";

  return (
    <>
      <input type="hidden" name="courseId" value={target.courseId} />
      <input type="hidden" name="lessonId" value={target.lessonId} />
      <input type="hidden" name="studentId" value={target.studentId} />
      <input type="hidden" name="attendance" value={attendance} />
      <input type="hidden" name="grade" value={grade} />

      {idError ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{idError}</AlertDescription>
        </Alert>
      ) : null}

      <FieldSet className="gap-3">
        <FieldLegend variant="label">Посещаемость</FieldLegend>
        <RadioGroup
          value={attendance}
          onValueChange={(value) => setAttendance(String(value))}
          className="grid-cols-2"
          aria-invalid={error("attendance") ? true : undefined}
          aria-describedby={error("attendance") ? "cell-attendance-error" : undefined}
        >
          {ATTENDANCE_OPTIONS.map((o) => (
            <FieldLabel key={o.value} htmlFor={`cell-attendance-${o.value}`}>
              <Field orientation="horizontal">
                <RadioGroupItem id={`cell-attendance-${o.value}`} value={o.value} />
                {o.label}
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        <FieldError id="cell-attendance-error">{error("attendance")}</FieldError>
      </FieldSet>

      <FieldSet className="gap-3">
        <FieldLegend variant="label">Оценка</FieldLegend>
        <RadioGroup
          value={grade}
          onValueChange={(value) => setGrade(String(value))}
          className="grid-cols-5"
          aria-invalid={error("grade") ? true : undefined}
          aria-describedby={error("grade") ? "cell-grade-error" : undefined}
        >
          {GRADE_OPTIONS.map((o) => (
            <FieldLabel key={o.value || "none"} htmlFor={`cell-grade-${o.value || "none"}`}>
              <Field orientation="horizontal">
                <RadioGroupItem id={`cell-grade-${o.value || "none"}`} value={o.value} />
                <span className="tabular-nums">
                  {o.label}
                  {o.hint ? <span className="sr-only"> {o.hint}</span> : null}
                </span>
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        <FieldError id="cell-grade-error">{error("grade")}</FieldError>
      </FieldSet>

      <Field data-invalid={error("comment") ? true : undefined} data-disabled={commentDisabled ? true : undefined}>
        <FieldLabel htmlFor="cell-comment">Комментарий</FieldLabel>
        <Textarea
          id="cell-comment"
          name="comment"
          rows={2}
          defaultValue={cell?.comment ?? ""}
          disabled={commentDisabled}
          aria-invalid={error("comment") ? true : undefined}
          aria-describedby={error("comment") ? "cell-comment-hint cell-comment-error" : "cell-comment-hint"}
        />
        <FieldDescription id="cell-comment-hint">
          {commentDisabled
            ? "Чтобы оставить комментарий, отметьте посещаемость или поставьте оценку: без них комментарий не сохраняется."
            : "Комментарий хранится вместе с оценкой, а без оценки — с отметкой посещаемости."}
        </FieldDescription>
        <FieldError id="cell-comment-error">{error("comment")}</FieldError>
      </Field>
    </>
  );
}
