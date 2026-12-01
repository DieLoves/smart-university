"use client";

/*
 * Диалог «Назначить» и кнопка удаления назначения. Устроены как teachers/teacher-dialog.tsx.
 * Правила (занятость, роль) проверяет база; её тексты показываются как есть.
 */

import { Plus, Trash2 } from "lucide-react";
import { createAssignmentAction, deleteAssignmentAction } from "@/server/assignments/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type Option = { value: string; label: string };

export function SelectField({
  name,
  label,
  placeholder,
  options,
  state,
  defaultValue,
  idPrefix,
}: {
  name: string;
  label: string;
  placeholder: string;
  options: Option[];
  state: FormState;
  defaultValue?: string;
  idPrefix: string;
}) {
  const error = state.fieldErrors?.[name]?.[0];
  const id = `${idPrefix}-${name}`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select name={name} items={options} defaultValue={defaultValue ?? null}>
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

export function AssignmentDialog({
  teachers,
  subjects,
  groups,
  periods,
  defaultPeriodId,
  defaultGroupId,
  defaultTeacherId,
}: {
  teachers: Option[];
  subjects: Option[];
  groups: Option[];
  periods: Option[];
  defaultPeriodId?: number | null;
  defaultGroupId?: number;
  defaultTeacherId?: number;
}) {
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus aria-hidden data-icon="inline-start" />
          Назначить
        </Button>
      }
      title="Новое назначение"
      description="Студенты группы будут записаны на курс автоматически."
      action={createAssignmentAction}
      submitLabel="Назначить"
    >
      {(state) => (
        <>
          <SelectField
            idPrefix="assignment"
            name="periodId"
            label="Семестр"
            placeholder="Выберите семестр"
            options={periods}
            state={state}
            defaultValue={defaultPeriodId ? String(defaultPeriodId) : undefined}
          />
          <SelectField
            idPrefix="assignment"
            name="groupId"
            label="Группа"
            placeholder="Выберите группу"
            options={groups}
            state={state}
            defaultValue={defaultGroupId ? String(defaultGroupId) : undefined}
          />
          <SelectField
            idPrefix="assignment"
            name="subjectId"
            label="Дисциплина"
            placeholder="Выберите дисциплину"
            options={subjects}
            state={state}
          />
          <SelectField
            idPrefix="assignment"
            name="teacherId"
            label="Преподаватель"
            placeholder="Выберите преподавателя"
            options={teachers}
            state={state}
            defaultValue={defaultTeacherId ? String(defaultTeacherId) : undefined}
          />
          <Field data-invalid={state.fieldErrors?.hours ? true : undefined}>
            <FieldLabel htmlFor="assignment-hours">Часов</FieldLabel>
            <Input
              id="assignment-hours"
              name="hours"
              type="number"
              inputMode="numeric"
              autoComplete="off"
              placeholder="72"
              aria-invalid={state.fieldErrors?.hours ? true : undefined}
              aria-describedby={state.fieldErrors?.hours ? "assignment-hours-error" : undefined}
            />
            <FieldError id="assignment-hours-error">{state.fieldErrors?.hours?.[0]}</FieldError>
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function DeleteAssignmentButton({ assignment }: { assignment: { id: number; subject: string; group: string } }) {
  return (
    <ConfirmAction
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Удалить назначение «${assignment.subject}», ${assignment.group}`}
        >
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить назначение?"
      description={
        `Назначение «${assignment.subject}» для группы ${assignment.group} будет удалено вместе с записями студентов на курс. ` +
        "Если по нему уже есть занятия или оценки, удалить его нельзя."
      }
      confirmLabel="Удалить"
      action={deleteAssignmentAction}
      hidden={{ id: String(assignment.id) }}
      destructive
    />
  );
}
