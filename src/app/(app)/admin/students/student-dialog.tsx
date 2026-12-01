"use client";

/*
 * Диалог студента: «Добавить» (список) и «Изменить» (карточка, Task 9) — один компонент; есть student —
 * поля заполнены и в форме лежит скрытый id. Группа выбирается только при создании: у существующего
 * студента её меняет перевод (sp_transfer_student), обычное сохранение группу не трогает.
 */

import { Pencil, Plus } from "lucide-react";
import { saveStudentAction } from "@/server/students/actions";
import type { FormState } from "@/server/forms";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type StudentFormData = {
  id: number;
  lastName: string;
  firstName: string;
  middleName: string | null;
  /** «2005-02-28» — формат поля type=date. */
  birthDate: string;
  phone: string;
  email: string;
  cardNo: string;
  admissionYear: number;
};

export type GroupOption = { id: number; name: string };

export function StudentDialog({ student, groups = [] }: { student?: StudentFormData; groups?: GroupOption[] }) {
  const editing = student !== undefined;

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
            Добавить студента
          </Button>
        )
      }
      title={editing ? "Изменить студента" : "Новый студент"}
      description={
        editing
          ? "Группу, статус и архив меняют отдельными действиями на карточке."
          : "Учётная запись для входа создаётся отдельно: студент регистрируется сам по номеру студбилета."
      }
      action={saveStudentAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <StudentFields student={student} groups={groups} state={state} />}
    </FormDialog>
  );
}

type TextFieldProps = {
  name: keyof Omit<StudentFormData, "id">;
  label: string;
  state: FormState;
  value?: string | number | null;
  placeholder?: string;
  type?: string;
  inputMode?: "numeric";
};

function TextField({ name, label, state, value, placeholder, type, inputMode }: TextFieldProps) {
  const error = state.fieldErrors?.[name]?.[0];
  const id = `student-${name}`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        defaultValue={value ?? undefined}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

function StudentFields({ student, groups, state }: { student?: StudentFormData; groups: GroupOption[]; state: FormState }) {
  const groupError = state.fieldErrors?.groupId?.[0];
  const groupItems = groups.map((g) => ({ value: String(g.id), label: g.name }));

  return (
    <>
      {student ? <input type="hidden" name="id" value={student.id} /> : null}
      <TextField name="lastName" label="Фамилия" state={state} value={student?.lastName} placeholder="Иванов" />
      <TextField name="firstName" label="Имя" state={state} value={student?.firstName} placeholder="Пётр" />
      <TextField
        name="middleName"
        label="Отчество (необязательно)"
        state={state}
        value={student?.middleName}
        placeholder="Сергеевич"
      />
      <TextField name="birthDate" label="Дата рождения" type="date" state={state} value={student?.birthDate} />
      <TextField name="phone" label="Телефон" type="tel" state={state} value={student?.phone} placeholder="+7 702 000 00 00" />
      <TextField
        name="email"
        label="E-mail"
        type="email"
        state={state}
        value={student?.email}
        placeholder="ivanov@students.example"
      />
      <TextField name="cardNo" label="Номер студбилета" state={state} value={student?.cardNo} placeholder="SU-2026-10001" />
      <TextField
        name="admissionYear"
        label="Год поступления"
        type="number"
        inputMode="numeric"
        state={state}
        value={student?.admissionYear}
        placeholder="2026"
      />
      {student ? null : (
        <Field data-invalid={groupError ? true : undefined}>
          <FieldLabel htmlFor="student-groupId">Группа</FieldLabel>
          <Select name="groupId" items={groupItems} defaultValue={null}>
            <SelectTrigger
              id="student-groupId"
              className="w-full"
              aria-invalid={groupError ? true : undefined}
              aria-describedby={groupError ? "student-groupId-error" : undefined}
            >
              <SelectValue placeholder="Выберите группу" />
            </SelectTrigger>
            <SelectContent>
              {groupItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError id="student-groupId-error">{groupError}</FieldError>
        </Field>
      )}
    </>
  );
}
