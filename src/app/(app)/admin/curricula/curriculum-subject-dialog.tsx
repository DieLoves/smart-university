"use client";

/*
 * Диалог «Добавить дисциплину в семестр» / «Изменить»: устроен как structure/faculty-dialog.tsx.
 * Специальность и семестр едут скрытыми полями — их выбрали карточкой и вкладкой, не формой.
 * Дисциплина и форма контроля — выпадающие списки (Select Base UI кладёт значение в FormData
 * через своё скрытое поле name), часы и зачётные единицы — числа.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteCurriculumSubjectAction, saveCurriculumSubjectAction } from "@/server/catalog/actions";
import { CONTROL_FORMS } from "@/server/catalog/schemas";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type PlanRow = {
  id: number;
  subjectId: number;
  subjectName: string;
  hours: number;
  credits: number;
  controlForm: string;
};
type Subject = { id: number; name: string };
type Scope = { specialtyId: number; semesterNo: number };

export function CurriculumSubjectDialog({
  scope,
  subjects,
  row,
}: {
  scope: Scope;
  subjects: Subject[];
  row?: PlanRow;
}) {
  const editing = row !== undefined;

  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Изменить «${row.subjectName}» в семестре ${scope.semesterNo}`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button variant="outline" size="sm" aria-label={`Добавить дисциплину в семестр ${scope.semesterNo}`}>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить дисциплину
          </Button>
        )
      }
      title={editing ? "Изменить дисциплину в плане" : `Дисциплина в семестр ${scope.semesterNo}`}
      action={saveCurriculumSubjectAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <Fields scope={scope} subjects={subjects} row={row} state={state} />}
    </FormDialog>
  );
}

function Fields({ scope, subjects, row, state }: { scope: Scope; subjects: Subject[]; row?: PlanRow; state: FormState }) {
  const errors = state.fieldErrors ?? {};
  const subjectItems = subjects.map((s) => ({ value: String(s.id), label: s.name }));
  const controlItems = CONTROL_FORMS.map((c) => ({ value: c, label: c }));

  return (
    <>
      {row ? <input type="hidden" name="id" value={row.id} /> : null}
      <input type="hidden" name="specialtyId" value={scope.specialtyId} />
      <input type="hidden" name="semesterNo" value={scope.semesterNo} />

      <Field data-invalid={errors.subjectId ? true : undefined}>
        <FieldLabel htmlFor="cs-subject">Дисциплина</FieldLabel>
        <Select name="subjectId" items={subjectItems} defaultValue={row ? String(row.subjectId) : null}>
          <SelectTrigger
            id="cs-subject"
            className="w-full"
            aria-invalid={errors.subjectId ? true : undefined}
            aria-describedby={errors.subjectId ? "cs-subject-error" : undefined}
          >
            <SelectValue placeholder="Выберите дисциплину" />
          </SelectTrigger>
          <SelectContent>
            {subjectItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError id="cs-subject-error">{errors.subjectId?.[0]}</FieldError>
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field data-invalid={errors.hours ? true : undefined}>
          <FieldLabel htmlFor="cs-hours">Часы</FieldLabel>
          <Input
            id="cs-hours"
            name="hours"
            type="number"
            inputMode="numeric"
            defaultValue={row?.hours}
            aria-invalid={errors.hours ? true : undefined}
            aria-describedby={errors.hours ? "cs-hours-error" : undefined}
          />
          <FieldError id="cs-hours-error">{errors.hours?.[0]}</FieldError>
        </Field>
        <Field data-invalid={errors.credits ? true : undefined}>
          <FieldLabel htmlFor="cs-credits">Зачётные единицы</FieldLabel>
          <Input
            id="cs-credits"
            name="credits"
            type="number"
            inputMode="numeric"
            defaultValue={row?.credits}
            aria-invalid={errors.credits ? true : undefined}
            aria-describedby={errors.credits ? "cs-credits-error" : undefined}
          />
          <FieldError id="cs-credits-error">{errors.credits?.[0]}</FieldError>
        </Field>
      </div>

      <Field data-invalid={errors.controlForm ? true : undefined}>
        <FieldLabel htmlFor="cs-control">Форма контроля</FieldLabel>
        <Select name="controlForm" items={controlItems} defaultValue={row?.controlForm ?? null}>
          <SelectTrigger
            id="cs-control"
            className="w-full"
            aria-invalid={errors.controlForm ? true : undefined}
            aria-describedby={errors.controlForm ? "cs-control-error" : undefined}
          >
            <SelectValue placeholder="Выберите форму контроля" />
          </SelectTrigger>
          <SelectContent>
            {controlItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError id="cs-control-error">{errors.controlForm?.[0]}</FieldError>
      </Field>
      <FieldError>{errors.semesterNo?.[0] ?? errors.specialtyId?.[0]}</FieldError>
    </>
  );
}

export function DeleteCurriculumSubjectButton({ row, semesterNo }: { row: PlanRow; semesterNo: number }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Убрать «${row.subjectName}» из семестра ${semesterNo}`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Убрать дисциплину из плана?"
      description={`«${row.subjectName}» будет убрана из семестра ${semesterNo}. Сама дисциплина в справочнике останется.`}
      confirmLabel="Убрать"
      action={deleteCurriculumSubjectAction}
      hidden={{ id: String(row.id) }}
      destructive
    />
  );
}
