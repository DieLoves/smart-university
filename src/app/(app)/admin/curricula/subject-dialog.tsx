"use client";

/*
 * Диалог дисциплины: один компонент и для «Добавить», и для «Изменить» (как faculty-dialog.tsx).
 * Есть subject — поля заполнены, в форме лежит скрытый id; нет — форма пустая, и действие создаёт
 * запись. Форма у FormDialog с noValidate, поэтому min/max на числовых полях лишь подсказывают
 * клавиатуре и стрелкам, а ошибки диапазона и пустого поля показываются текстом zod под полем.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteSubjectAction, saveSubjectAction } from "@/server/catalog/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type Subject = { id: number; name: string; code: string; credits: number; hours: number };

export function SubjectDialog({ subject }: { subject?: Subject }) {
  const editing = subject !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Изменить дисциплину «${subject.name}»`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить дисциплину
          </Button>
        )
      }
      title={editing ? "Изменить дисциплину" : "Новая дисциплина"}
      action={saveSubjectAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <SubjectFields subject={subject} state={state} />}
    </FormDialog>
  );
}

function SubjectFields({ subject, state }: { subject?: Subject; state: FormState }) {
  const errors = state.fieldErrors ?? {};

  return (
    <>
      {subject ? <input type="hidden" name="id" value={subject.id} /> : null}

      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="subject-name">Название</FieldLabel>
        <Input
          id="subject-name"
          name="name"
          defaultValue={subject?.name}
          autoComplete="off"
          placeholder="Базы данных"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "subject-name-error" : undefined}
        />
        <FieldError id="subject-name-error">{errors.name?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.code ? true : undefined}>
        <FieldLabel htmlFor="subject-code">Код</FieldLabel>
        <Input
          id="subject-code"
          name="code"
          defaultValue={subject?.code}
          autoComplete="off"
          spellCheck={false}
          placeholder="DB101"
          className="uppercase placeholder:normal-case"
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={errors.code ? "subject-code-error" : undefined}
        />
        <FieldError id="subject-code-error">{errors.code?.[0]}</FieldError>
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field data-invalid={errors.credits ? true : undefined}>
          <FieldLabel htmlFor="subject-credits">Зачётные единицы</FieldLabel>
          <Input
            id="subject-credits"
            name="credits"
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            defaultValue={subject?.credits}
            aria-invalid={errors.credits ? true : undefined}
            aria-describedby={errors.credits ? "subject-credits-error" : undefined}
          />
          <FieldError id="subject-credits-error">{errors.credits?.[0]}</FieldError>
        </Field>
        <Field data-invalid={errors.hours ? true : undefined}>
          <FieldLabel htmlFor="subject-hours">Часы</FieldLabel>
          <Input
            id="subject-hours"
            name="hours"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            defaultValue={subject?.hours}
            aria-invalid={errors.hours ? true : undefined}
            aria-describedby={errors.hours ? "subject-hours-error" : undefined}
          />
          <FieldError id="subject-hours-error">{errors.hours?.[0]}</FieldError>
        </Field>
      </div>
    </>
  );
}

export function DeleteSubjectButton({ subject }: { subject: Subject }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Удалить дисциплину «${subject.name}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить дисциплину?"
      description={
        `Дисциплина «${subject.name}» будет удалена без возможности восстановления. ` +
        "Дисциплину из учебного плана или курса удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteSubjectAction}
      hidden={{ id: String(subject.id) }}
      destructive
    />
  );
}
