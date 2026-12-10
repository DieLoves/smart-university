"use client";

/*
 * Диалог «Назначить» и кнопка удаления назначения. Устроены как teachers/teacher-dialog.tsx.
 * Правила (занятость, роль) проверяет база; её тексты показываются как есть.
 */

import { Plus, Trash2 } from "lucide-react";
import { createAssignmentAction, deleteAssignmentAction } from "@/server/assignments/actions";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectField, type Option } from "@/components/common/select-field";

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
            id="assignment-periodId"
            name="periodId"
            label="Семестр"
            placeholder="Выберите семестр"
            options={periods}
            error={state.fieldErrors?.periodId?.[0]}
            defaultValue={defaultPeriodId ? String(defaultPeriodId) : undefined}
          />
          <SelectField
            id="assignment-groupId"
            name="groupId"
            label="Группа"
            placeholder="Выберите группу"
            options={groups}
            error={state.fieldErrors?.groupId?.[0]}
            defaultValue={defaultGroupId ? String(defaultGroupId) : undefined}
          />
          <SelectField
            id="assignment-subjectId"
            name="subjectId"
            label="Дисциплина"
            placeholder="Выберите дисциплину"
            options={subjects}
            error={state.fieldErrors?.subjectId?.[0]}
          />
          <SelectField
            id="assignment-teacherId"
            name="teacherId"
            label="Преподаватель"
            placeholder="Выберите преподавателя"
            options={teachers}
            error={state.fieldErrors?.teacherId?.[0]}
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
