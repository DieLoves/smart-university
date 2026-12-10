"use client";

/*
 * Диалог группы: один компонент на «Добавить» и «Изменить». specialtyId у группы в дереве нет —
 * секция передаёт специальность, внутри которой нарисована кнопка.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteGroupAction, saveGroupAction } from "@/server/structure/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectField, type Option } from "@/components/common/select-field";

type Group = { id: number; name: string; admissionYear: number };

export function GroupDialog({
  specialties,
  specialtyId,
  group,
}: {
  specialties: Option[];
  specialtyId: number;
  group?: Group;
}) {
  const editing = group !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-xs" aria-label={`Изменить группу «${group.name}»`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button variant="ghost" size="xs">
            <Plus aria-hidden data-icon="inline-start" />
            Добавить группу
          </Button>
        )
      }
      title={editing ? "Изменить группу" : "Новая группа"}
      action={saveGroupAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <GroupFields specialties={specialties} specialtyId={specialtyId} group={group} state={state} />}
    </FormDialog>
  );
}

function GroupFields({
  specialties,
  specialtyId,
  group,
  state,
}: {
  specialties: Option[];
  specialtyId: number;
  group?: Group;
  state: FormState;
}) {
  const errors = state.fieldErrors ?? {};

  return (
    <>
      {group ? <input type="hidden" name="id" value={group.id} /> : null}

      <SelectField
        id="group-specialty"
        name="specialtyId"
        label="Специальность"
        placeholder="Выберите специальность"
        options={specialties}
        defaultValue={String(specialtyId)}
        error={errors.specialtyId?.[0]}
      />

      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="group-name">Название</FieldLabel>
        <Input
          id="group-name"
          name="name"
          defaultValue={group?.name}
          autoComplete="off"
          spellCheck={false}
          placeholder="ИВТ-26-1"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "group-name-error" : undefined}
        />
        <FieldError id="group-name-error">{errors.name?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.admissionYear ? true : undefined}>
        <FieldLabel htmlFor="group-year">Год поступления</FieldLabel>
        <Input
          id="group-year"
          name="admissionYear"
          type="number"
          inputMode="numeric"
          defaultValue={group?.admissionYear ?? new Date().getFullYear()}
          autoComplete="off"
          aria-invalid={errors.admissionYear ? true : undefined}
          aria-describedby={errors.admissionYear ? "group-year-error" : undefined}
        />
        <FieldError id="group-year-error">{errors.admissionYear?.[0]}</FieldError>
      </Field>
    </>
  );
}

export function DeleteGroupButton({ group }: { group: Group }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={`Удалить группу «${group.name}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить группу?"
      description={
        `Группа «${group.name}» будет удалена без возможности восстановления. ` +
        "Группу со студентами (в том числе архивными) или курсами удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteGroupAction}
      hidden={{ id: String(group.id) }}
      destructive
    />
  );
}
