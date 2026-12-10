"use client";

/*
 * Диалог специальности: один компонент на «Добавить» и «Изменить» (как faculty-dialog.tsx).
 * Есть specialty — поля заполнены и в форме скрытый id; нет — форма пустая. У специальности в
 * дереве нет facultyId, поэтому секция передаёт его отдельно: это факультет, внутри которого
 * нарисована кнопка.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteSpecialtyAction, saveSpecialtyAction } from "@/server/structure/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectField, type Option } from "@/components/common/select-field";

type Specialty = { id: number; name: string; code: string };

export function SpecialtyDialog({
  faculties,
  facultyId,
  specialty,
}: {
  faculties: Option[];
  /** Факультет, выбранный заранее: тот, в чьей карточке стоит кнопка. */
  facultyId: number;
  specialty?: Specialty;
}) {
  const editing = specialty !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Изменить специальность «${specialty.name}»`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <Plus aria-hidden data-icon="inline-start" />
            Добавить специальность
          </Button>
        )
      }
      title={editing ? "Изменить специальность" : "Новая специальность"}
      description={editing ? "Факультет можно сменить: специальность переедет вместе с группами." : undefined}
      action={saveSpecialtyAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <SpecialtyFields faculties={faculties} facultyId={facultyId} specialty={specialty} state={state} />}
    </FormDialog>
  );
}

function SpecialtyFields({
  faculties,
  facultyId,
  specialty,
  state,
}: {
  faculties: Option[];
  facultyId: number;
  specialty?: Specialty;
  state: FormState;
}) {
  const errors = state.fieldErrors ?? {};

  return (
    <>
      {specialty ? <input type="hidden" name="id" value={specialty.id} /> : null}

      <SelectField
        id="specialty-faculty"
        name="facultyId"
        label="Факультет"
        placeholder="Выберите факультет"
        options={faculties}
        defaultValue={String(facultyId)}
        error={errors.facultyId?.[0]}
      />

      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="specialty-name">Название</FieldLabel>
        <Input
          id="specialty-name"
          name="name"
          defaultValue={specialty?.name}
          autoComplete="off"
          placeholder="Программная инженерия"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "specialty-name-error" : undefined}
        />
        <FieldError id="specialty-name-error">{errors.name?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.code ? true : undefined}>
        <FieldLabel htmlFor="specialty-code">Код</FieldLabel>
        <Input
          id="specialty-code"
          name="code"
          defaultValue={specialty?.code}
          autoComplete="off"
          spellCheck={false}
          placeholder="ПИ"
          className="uppercase placeholder:normal-case"
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={errors.code ? "specialty-code-hint specialty-code-error" : "specialty-code-hint"}
        />
        <FieldDescription id="specialty-code-hint">Уникальный, сохраняется заглавными буквами.</FieldDescription>
        <FieldError id="specialty-code-error">{errors.code?.[0]}</FieldError>
      </Field>
    </>
  );
}

export function DeleteSpecialtyButton({ specialty }: { specialty: Specialty }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Удалить специальность «${specialty.name}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить специальность?"
      description={
        `Специальность «${specialty.name}» будет удалена без возможности восстановления. ` +
        "Специальность с группами или учебными планами удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteSpecialtyAction}
      hidden={{ id: String(specialty.id) }}
      destructive
    />
  );
}
