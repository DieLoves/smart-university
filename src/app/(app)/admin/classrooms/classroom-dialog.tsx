"use client";

/*
 * Диалог аудитории: один компонент на «Добавить» и «Изменить» (см. curricula/subject-dialog.tsx).
 * Вместимость — type="number" с min/max; форма у FormDialog с noValidate, так что ошибку диапазона
 * или пустого поля показывает zod-текст под полем, а не подсказка браузера.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteClassroomAction, saveClassroomAction } from "@/server/catalog/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type Classroom = { id: number; name: string; building: string; capacity: number };

export function ClassroomDialog({ classroom }: { classroom?: Classroom }) {
  const editing = classroom !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Изменить аудиторию «${classroom.name}»`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить аудиторию
          </Button>
        )
      }
      title={editing ? "Изменить аудиторию" : "Новая аудитория"}
      action={saveClassroomAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <ClassroomFields classroom={classroom} state={state} />}
    </FormDialog>
  );
}

function ClassroomFields({ classroom, state }: { classroom?: Classroom; state: FormState }) {
  const errors = state.fieldErrors ?? {};

  return (
    <>
      {classroom ? <input type="hidden" name="id" value={classroom.id} /> : null}

      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="classroom-name">Название</FieldLabel>
        <Input
          id="classroom-name"
          name="name"
          defaultValue={classroom?.name}
          autoComplete="off"
          placeholder="A-101"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "classroom-name-error" : undefined}
        />
        <FieldError id="classroom-name-error">{errors.name?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.building ? true : undefined}>
        <FieldLabel htmlFor="classroom-building">Корпус</FieldLabel>
        <Input
          id="classroom-building"
          name="building"
          defaultValue={classroom?.building}
          autoComplete="off"
          placeholder="Главный корпус"
          aria-invalid={errors.building ? true : undefined}
          aria-describedby={errors.building ? "classroom-building-error" : undefined}
        />
        <FieldError id="classroom-building-error">{errors.building?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.capacity ? true : undefined}>
        <FieldLabel htmlFor="classroom-capacity">Вместимость</FieldLabel>
        <Input
          id="classroom-capacity"
          name="capacity"
          type="number"
          inputMode="numeric"
          min={1}
          max={1000}
          defaultValue={classroom?.capacity}
          aria-invalid={errors.capacity ? true : undefined}
          aria-describedby={errors.capacity ? "classroom-capacity-error" : undefined}
        />
        <FieldError id="classroom-capacity-error">{errors.capacity?.[0]}</FieldError>
      </Field>
    </>
  );
}

export function DeleteClassroomButton({ classroom }: { classroom: Classroom }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Удалить аудиторию «${classroom.name}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить аудиторию?"
      description={
        `Аудитория «${classroom.name}» будет удалена без возможности восстановления. ` +
        "Аудиторию с занятиями в расписании удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteClassroomAction}
      hidden={{ id: String(classroom.id) }}
      destructive
    />
  );
}
