"use client";

/*
 * Диалог «Создать тест» (со страницы списка) и «Параметры» (из конструктора): одна форма на saveExamAction.
 * Экзамен строгий: окно и число попыток обязательны (CHECK exams_exam_strict_check в БД), поэтому при выборе
 * «Экзамен» эти поля помечаются обязательными. После создания действие переводит в конструктор.
 */

import { useState } from "react";
import { Plus, Settings2 } from "lucide-react";
import { saveExamAction } from "@/server/exams/actions";
import { EXAM_KINDS, EXAM_KIND_LABELS, EXAM_LIMITS, type ExamKind } from "@/server/exams/constants";
import type { FormState } from "@/server/forms";
import { FormDialog } from "@/components/common/form-dialog";
import { SelectField, type Option } from "@/components/common/select-field";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

/** Параметры теста для формы; даты уже в формате datetime-local ("YYYY-MM-DDTHH:mm", местное время). */
export type ExamFormValues = {
  examId: number;
  courseId: number;
  kind: ExamKind;
  title: string;
  description: string | null;
  opensAt: string;
  closesAt: string;
  durationMin: number;
  maxAttempts: number | null;
  passPercent: number;
};

const { durationMin, passPercent, maxAttempts } = EXAM_LIMITS;

function ExamFields({ prefix, state, courses, values }: { prefix: string; state: FormState; courses: Option[]; values?: ExamFormValues }) {
  const [kind, setKind] = useState<ExamKind>(values?.kind ?? "test");
  const error = (name: string) => state.fieldErrors?.[name]?.[0];
  const strict = kind === "exam";
  const star = strict ? " *" : "";

  return (
    <>
      {values ? (
        <>
          <input type="hidden" name="examId" value={values.examId} />
          {/* Курс теста не меняется (БД не даст после первой попытки): отдельное поле нужно только при создании. */}
          <input type="hidden" name="courseId" value={values.courseId} />
        </>
      ) : (
        <SelectField
          id={`${prefix}-courseId`}
          name="courseId"
          label="Курс"
          placeholder="Дисциплина · группа"
          options={courses}
          error={error("courseId")}
        />
      )}

      <Field data-invalid={error("kind") ? true : undefined}>
        <FieldLabel id={`${prefix}-kind-label`}>Вид</FieldLabel>
        <RadioGroup
          name="kind"
          value={kind}
          onValueChange={(value) => setKind(value as ExamKind)}
          aria-labelledby={`${prefix}-kind-label`}
          className="grid-cols-2"
        >
          {EXAM_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm has-data-checked:border-primary">
              <RadioGroupItem value={k} />
              {EXAM_KIND_LABELS[k]}
            </label>
          ))}
        </RadioGroup>
        <FieldDescription>
          {strict ? "Экзамен строгий: нужны окно проведения и число попыток." : "Тест можно открыть без окна и с любым числом попыток."}
        </FieldDescription>
        <FieldError>{error("kind")}</FieldError>
      </Field>

      <Field data-invalid={error("title") ? true : undefined}>
        <FieldLabel htmlFor={`${prefix}-title`}>Название</FieldLabel>
        <Input
          id={`${prefix}-title`}
          name="title"
          autoComplete="off"
          defaultValue={values?.title}
          aria-invalid={error("title") ? true : undefined}
          aria-describedby={error("title") ? `${prefix}-title-error` : undefined}
        />
        <FieldError id={`${prefix}-title-error`}>{error("title")}</FieldError>
      </Field>

      <Field data-invalid={error("description") ? true : undefined}>
        <FieldLabel htmlFor={`${prefix}-description`}>Описание</FieldLabel>
        <Textarea
          id={`${prefix}-description`}
          name="description"
          placeholder="Необязательно"
          defaultValue={values?.description ?? undefined}
          aria-invalid={error("description") ? true : undefined}
          aria-describedby={error("description") ? `${prefix}-description-error` : undefined}
        />
        <FieldError id={`${prefix}-description-error`}>{error("description")}</FieldError>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={error("opensAt") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-opensAt`}>{`Начало${star}`}</FieldLabel>
          <Input
            id={`${prefix}-opensAt`}
            name="opensAt"
            type="datetime-local"
            defaultValue={values?.opensAt}
            required={strict}
            aria-invalid={error("opensAt") ? true : undefined}
            aria-describedby={error("opensAt") ? `${prefix}-opensAt-error` : undefined}
          />
          <FieldError id={`${prefix}-opensAt-error`}>{error("opensAt")}</FieldError>
        </Field>
        <Field data-invalid={error("closesAt") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-closesAt`}>{`Окончание${star}`}</FieldLabel>
          <Input
            id={`${prefix}-closesAt`}
            name="closesAt"
            type="datetime-local"
            defaultValue={values?.closesAt}
            required={strict}
            aria-invalid={error("closesAt") ? true : undefined}
            aria-describedby={error("closesAt") ? `${prefix}-closesAt-error` : undefined}
          />
          <FieldError id={`${prefix}-closesAt-error`}>{error("closesAt")}</FieldError>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field data-invalid={error("durationMin") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-durationMin`}>Минут</FieldLabel>
          <Input
            id={`${prefix}-durationMin`}
            name="durationMin"
            type="number"
            inputMode="numeric"
            min={durationMin.min}
            max={durationMin.max}
            defaultValue={values?.durationMin ?? 30}
            aria-invalid={error("durationMin") ? true : undefined}
            aria-describedby={error("durationMin") ? `${prefix}-durationMin-error` : undefined}
          />
          <FieldError id={`${prefix}-durationMin-error`}>{error("durationMin")}</FieldError>
        </Field>
        <Field data-invalid={error("maxAttempts") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-maxAttempts`}>{`Попыток${star}`}</FieldLabel>
          <Input
            id={`${prefix}-maxAttempts`}
            name="maxAttempts"
            type="number"
            inputMode="numeric"
            min={maxAttempts.min}
            max={maxAttempts.max}
            placeholder={strict ? undefined : "без лимита"}
            defaultValue={values?.maxAttempts ?? undefined}
            required={strict}
            aria-invalid={error("maxAttempts") ? true : undefined}
            aria-describedby={error("maxAttempts") ? `${prefix}-maxAttempts-error` : undefined}
          />
          <FieldError id={`${prefix}-maxAttempts-error`}>{error("maxAttempts")}</FieldError>
        </Field>
        <Field data-invalid={error("passPercent") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-passPercent`}>Проходной, %</FieldLabel>
          <Input
            id={`${prefix}-passPercent`}
            name="passPercent"
            type="number"
            inputMode="numeric"
            min={passPercent.min}
            max={passPercent.max}
            defaultValue={values?.passPercent ?? 60}
            aria-invalid={error("passPercent") ? true : undefined}
            aria-describedby={error("passPercent") ? `${prefix}-passPercent-error` : undefined}
          />
          <FieldError id={`${prefix}-passPercent-error`}>{error("passPercent")}</FieldError>
        </Field>
      </div>
    </>
  );
}

export function CreateExamDialog({ courses }: { courses: Option[] }) {
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus aria-hidden data-icon="inline-start" />
          Создать тест
        </Button>
      }
      title="Новый тест"
      description="Сначала параметры, вопросы добавляются в конструкторе. Студентам тест виден после публикации."
      action={saveExamAction}
      submitLabel="Создать"
    >
      {(state) => <ExamFields prefix="exam-new" state={state} courses={courses} />}
    </FormDialog>
  );
}

export function EditExamDialog({ values }: { values: ExamFormValues }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Settings2 aria-hidden data-icon="inline-start" />
          Параметры
        </Button>
      }
      title="Параметры теста"
      description="После первой попытки вид, длительность и проходной процент менять нельзя — это проверяет база."
      action={saveExamAction}
    >
      {(state) => <ExamFields prefix={`exam-${values.examId}`} state={state} courses={[]} values={values} />}
    </FormDialog>
  );
}
