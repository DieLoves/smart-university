"use client";

/*
 * Диалог вопроса (новый и «Изменить»). Ответы — динамический список: у вопроса с одним верным ответом
 * отметка верного — переключатель (радио), у вопроса с несколькими — флажки. Форма уходит полями
 * answers.N.text / answers.N.isCorrect (так их читает схема); пустые варианты сервер отбрасывает.
 */

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { saveQuestionAction } from "@/server/exams/actions";
import { EXAM_LIMITS, QUESTION_TYPES, QUESTION_TYPE_LABELS, type QuestionType } from "@/server/exams/constants";
import type { FormState } from "@/server/forms";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

export type EditableQuestion = {
  questionId: number;
  text: string;
  type: QuestionType;
  points: number;
  answers: { text: string; isCorrect: boolean }[];
};

type Row = { key: number; text: string; isCorrect: boolean };

const { answers: answerLimits, points: pointLimits } = EXAM_LIMITS;
let rowKeys = 0;
/** Ключ строки нужен только React, чтобы удаление средней строки не перемешало введённый текст. */
const makeRow = (text = "", isCorrect = false): Row => ({ key: rowKeys++, text, isCorrect });

/** Сколько пустых вариантов предлагает новый вопрос. */
const NEW_ROWS = 4;

function QuestionFields({ examId, question, state }: { examId: number; question?: EditableQuestion; state: FormState }) {
  const [type, setType] = useState<QuestionType>(question?.type ?? "single");
  const [rows, setRows] = useState<Row[]>(() =>
    question ? question.answers.map((a) => makeRow(a.text, a.isCorrect)) : Array.from({ length: NEW_ROWS }, () => makeRow()),
  );
  const error = (name: string) => state.fieldErrors?.[name]?.[0];
  const prefix = question ? `question-${question.questionId}` : "question-new";

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function changeType(next: QuestionType) {
    setType(next);
    if (next === "single") {
      // Верный ответ один: оставляем первый отмеченный.
      setRows((rs) => {
        const first = rs.find((r) => r.isCorrect)?.key;
        return rs.map((r) => ({ ...r, isCorrect: r.key === first }));
      });
    }
  }

  const correctKey = rows.find((r) => r.isCorrect)?.key;

  return (
    <>
      <input type="hidden" name="examId" value={examId} />
      {question ? <input type="hidden" name="questionId" value={question.questionId} /> : null}

      <Field data-invalid={error("text") ? true : undefined}>
        <FieldLabel htmlFor={`${prefix}-text`}>Вопрос</FieldLabel>
        <Textarea
          id={`${prefix}-text`}
          name="text"
          defaultValue={question?.text}
          aria-invalid={error("text") ? true : undefined}
          aria-describedby={error("text") ? `${prefix}-text-error` : undefined}
        />
        <FieldError id={`${prefix}-text-error`}>{error("text")}</FieldError>
      </Field>

      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Field data-invalid={error("type") ? true : undefined}>
          <FieldLabel id={`${prefix}-type-label`}>Тип</FieldLabel>
          <RadioGroup
            name="type"
            value={type}
            onValueChange={(value) => changeType(value as QuestionType)}
            aria-labelledby={`${prefix}-type-label`}
          >
            {QUESTION_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-2 text-sm">
                <RadioGroupItem value={t} />
                {QUESTION_TYPE_LABELS[t]}
              </label>
            ))}
          </RadioGroup>
          <FieldError>{error("type")}</FieldError>
        </Field>
        <Field data-invalid={error("points") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-points`}>Баллы</FieldLabel>
          <Input
            id={`${prefix}-points`}
            name="points"
            type="number"
            inputMode="numeric"
            min={pointLimits.min}
            max={pointLimits.max}
            defaultValue={question?.points ?? 1}
            aria-invalid={error("points") ? true : undefined}
            aria-describedby={error("points") ? `${prefix}-points-error` : undefined}
          />
          <FieldError id={`${prefix}-points-error`}>{error("points")}</FieldError>
        </Field>
      </div>

      <Field data-invalid={error("answers") ? true : undefined}>
        <FieldLabel id={`${prefix}-answers-label`}>Варианты ответа</FieldLabel>
        <FieldDescription>
          {type === "single"
            ? "Отметьте один верный вариант."
            : "Отметьте все верные варианты. Студент получит долю балла за каждый верный выбор, неверный выбор её снимает."} Пустые строки не сохраняются; нужно от{" "}
          {answerLimits.min} до {answerLimits.max} вариантов.
        </FieldDescription>
        <RadioGroup
          value={correctKey === undefined ? "" : String(correctKey)}
          onValueChange={(value) => setRows((rs) => rs.map((r) => ({ ...r, isCorrect: String(r.key) === value })))}
          aria-labelledby={`${prefix}-answers-label`}
          className="gap-2"
        >
          <ol className="flex flex-col gap-2">
            {rows.map((row, i) => (
              <li key={row.key} className="flex items-center gap-2">
                {type === "single" ? (
                  <RadioGroupItem value={String(row.key)} aria-label={`Верный ответ: вариант ${i + 1}`} />
                ) : (
                  <input
                    type="checkbox"
                    checked={row.isCorrect}
                    onChange={(event) => update(row.key, { isCorrect: event.target.checked })}
                    aria-label={`Верный ответ: вариант ${i + 1}`}
                    className="size-4 shrink-0 accent-primary"
                  />
                )}
                <Input
                  name={`answers.${i}.text`}
                  value={row.text}
                  onChange={(event) => update(row.key, { text: event.target.value })}
                  autoComplete="off"
                  aria-label={`Вариант ${i + 1}`}
                />
                {row.isCorrect ? <input type="hidden" name={`answers.${i}.isCorrect`} value="on" /> : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Удалить вариант ${i + 1}`}
                  disabled={rows.length <= answerLimits.min}
                  onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ol>
        </RadioGroup>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={rows.length >= answerLimits.max}
          onClick={() => setRows((rs) => [...rs, makeRow()])}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Добавить вариант
        </Button>
        <FieldError id={`${prefix}-answers-error`}>{error("answers")}</FieldError>
      </Field>
    </>
  );
}

export function QuestionDialog({ examId, question }: { examId: number; question?: EditableQuestion }) {
  return (
    <FormDialog
      trigger={
        question ? (
          <Button variant="outline" size="sm">
            <Pencil aria-hidden data-icon="inline-start" />
            Изменить
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить вопрос
          </Button>
        )
      }
      title={question ? "Изменить вопрос" : "Новый вопрос"}
      action={saveQuestionAction}
      submitLabel={question ? "Сохранить" : "Добавить"}
    >
      {(state) => <QuestionFields examId={examId} question={question} state={state} />}
    </FormDialog>
  );
}
