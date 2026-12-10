"use client";

/*
 * Диалог «Перевести в группу»: id студента уходит скрытым полем, группа — выбором из списка.
 * Текущей группы в списке нет (её отфильтровала карточка), а «та же группа» и «студент в архиве»
 * сервер всё равно проверяет сам — их текст показывает FormDialog как есть.
 */

import { ArrowRightLeft } from "lucide-react";
import { transferStudentAction } from "@/server/students/actions";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/common/select-field";

export function TransferDialog({
  studentId,
  fullName,
  currentGroup,
  groups,
}: {
  studentId: number;
  fullName: string;
  currentGroup: string;
  groups: { id: number; name: string }[];
}) {
  const options = groups.map((g) => ({ value: String(g.id), label: g.name }));

  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <ArrowRightLeft aria-hidden data-icon="inline-start" />
          Перевести в группу
        </Button>
      }
      title="Перевести в группу"
      description={`${fullName}: сейчас в группе ${currentGroup}.`}
      action={transferStudentAction}
      submitLabel="Перевести"
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={studentId} />
          <SelectField
            id="transfer-groupId"
            name="groupId"
            label="Новая группа"
            placeholder="Выберите группу"
            options={options}
            error={state.fieldErrors?.groupId?.[0]}
          />
          {state.fieldErrors?.id?.[0] ? <p role="alert" className="text-sm text-destructive">{state.fieldErrors.id[0]}</p> : null}
        </>
      )}
    </FormDialog>
  );
}
