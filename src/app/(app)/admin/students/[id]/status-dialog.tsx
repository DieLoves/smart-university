"use client";

/* Диалог «Изменить статус»: id — скрытое поле, status — выбор из STUDENT_STATUSES без текущего статуса. */

import { UserCog } from "lucide-react";
import { setStudentStatusAction } from "@/server/students/actions";
import { STUDENT_STATUSES, type StudentStatus } from "@/server/students/constants";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/common/select-field";

const allOptions = Object.entries(STUDENT_STATUSES).map(([value, label]) => ({ value, label }));

export function StatusDialog({
  studentId,
  fullName,
  status,
}: {
  studentId: number;
  fullName: string;
  status: StudentStatus;
}) {
  const options = allOptions.filter((o) => o.value !== status);

  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <UserCog aria-hidden data-icon="inline-start" />
          Изменить статус
        </Button>
      }
      title="Изменить статус"
      description={`${fullName}: сейчас «${STUDENT_STATUSES[status]}».`}
      action={setStudentStatusAction}
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={studentId} />
          <SelectField
            id="status-value"
            name="status"
            label="Статус"
            placeholder="Выберите статус"
            options={options}
            error={state.fieldErrors?.status?.[0]}
          />
          {state.fieldErrors?.id?.[0] ? <p role="alert" className="text-sm text-destructive">{state.fieldErrors.id[0]}</p> : null}
        </>
      )}
    </FormDialog>
  );
}
