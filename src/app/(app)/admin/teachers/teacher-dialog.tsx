"use client";

/*
 * Диалоги преподавателя: «Добавить» (список) и «Изменить» (карточка) — один компонент; есть teacher —
 * поля заполнены и в форме лежит скрытый id. Устроен как structure/faculty-dialog.tsx.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteTeacherAction, saveTeacherAction } from "@/server/teachers/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type TeacherFormData = {
  id: number;
  lastName: string;
  firstName: string;
  middleName: string | null;
  email: string;
  phone: string;
  department: string;
  position: string;
};

export function TeacherDialog({ teacher }: { teacher?: TeacherFormData }) {
  const editing = teacher !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="outline">
            <Pencil aria-hidden data-icon="inline-start" />
            Изменить
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить преподавателя
          </Button>
        )
      }
      title={editing ? "Изменить преподавателя" : "Новый преподаватель"}
      description={editing ? undefined : "Учётная запись для входа создаётся отдельно: преподаватель регистрируется сам."}
      action={saveTeacherAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <TeacherFields teacher={teacher} state={state} />}
    </FormDialog>
  );
}

type TextFieldProps = {
  name: keyof Omit<TeacherFormData, "id">;
  label: string;
  state: FormState;
  value?: string | null;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
};

function TextField({ name, label, state, value, placeholder, type, autoComplete = "off" }: TextFieldProps) {
  const error = state.fieldErrors?.[name]?.[0];
  const id = `teacher-${name}`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={value ?? undefined}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

function TeacherFields({ teacher, state }: { teacher?: TeacherFormData; state: FormState }) {
  return (
    <>
      {teacher ? <input type="hidden" name="id" value={teacher.id} /> : null}
      <TextField name="lastName" label="Фамилия" state={state} value={teacher?.lastName} placeholder="Иванов" />
      <TextField name="firstName" label="Имя" state={state} value={teacher?.firstName} placeholder="Пётр" />
      <TextField
        name="middleName"
        label="Отчество (необязательно)"
        state={state}
        value={teacher?.middleName}
        placeholder="Сергеевич"
      />
      <TextField
        name="email"
        label="E-mail"
        type="email"
        state={state}
        value={teacher?.email}
        placeholder="ivanov@university.example"
      />
      <TextField name="phone" label="Телефон" type="tel" state={state} value={teacher?.phone} placeholder="+7 701 000 00 00" />
      <TextField
        name="department"
        label="Кафедра"
        state={state}
        value={teacher?.department}
        placeholder="Кафедра информатики"
      />
      <TextField name="position" label="Должность" state={state} value={teacher?.position} placeholder="доцент" />
    </>
  );
}

export function DeleteTeacherButton({ teacher }: { teacher: { id: number; fullName: string } }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Удалить преподавателя «${teacher.fullName}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить преподавателя?"
      description={
        `Преподаватель «${teacher.fullName}» будет удалён без возможности восстановления. ` +
        "Преподавателя с назначенными курсами удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteTeacherAction}
      hidden={{ id: String(teacher.id) }}
      destructive
    />
  );
}
