"use client";

/* Замена преподавателя в назначении: меняется только teacher_id, занятия остаются за курсом. */

import { UserRoundPen } from "lucide-react";
import { reassignTeacherAction } from "@/server/assignments/actions";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { SelectField, type Option } from "@/components/common/select-field";

export function ReassignDialog({
  assignment,
  teachers,
}: {
  assignment: { id: number; subject: string; group: string; teacherId: number };
  teachers: Option[];
}) {
  const options = teachers.filter((t) => t.value !== String(assignment.teacherId));

  return (
    <FormDialog
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Заменить преподавателя: «${assignment.subject}», ${assignment.group}`}
        >
          <UserRoundPen aria-hidden />
        </Button>
      }
      title="Заменить преподавателя"
      description={`«${assignment.subject}», группа ${assignment.group}. Занятия сохранятся; если у нового преподавателя в это время другое занятие, замена не пройдёт.`}
      action={reassignTeacherAction}
      submitLabel="Заменить"
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={assignment.id} />
          <SelectField
            id={`reassign-${assignment.id}-teacherId`}
            name="teacherId"
            label="Преподаватель"
            placeholder="Выберите преподавателя"
            options={options}
            error={state.fieldErrors?.teacherId?.[0]}
          />
        </>
      )}
    </FormDialog>
  );
}
