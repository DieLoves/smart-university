"use client";

/*
 * «Копировать в группы» (0019): галочки по своим курсам, кроме курса теста; выбранные id уходят одной строкой
 * через запятую (rawForm теряет повторяющиеся поля). Копии создаёт sp_copy_exam — всё или ничего.
 */

import { useState } from "react";
import { Copy } from "lucide-react";
import { copyExamAction } from "@/server/exams/actions";
import type { CopyTarget } from "@/server/exams/queries";
import type { FormState } from "@/server/forms";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";

function CopyFields({ examId, targets, state }: { examId: number; targets: CopyTarget[]; state: FormState }) {
  const [chosen, setChosen] = useState<number[]>([]);
  const error = state.fieldErrors?.courseIds?.[0];
  return (
    <FieldSet data-invalid={error ? true : undefined}>
      <input type="hidden" name="examId" value={examId} />
      <input type="hidden" name="courseIds" value={chosen.join(",")} />
      <FieldLegend variant="label">Куда скопировать</FieldLegend>
      <FieldDescription>Сначала курсы того же семестра и той же дисциплины.</FieldDescription>
      <div className="grid gap-2">
        {targets.map((t) => (
          <FieldLabel key={t.courseId} htmlFor={`copy-${t.courseId}`}>
            <Field orientation="horizontal">
              <Checkbox
                id={`copy-${t.courseId}`}
                checked={chosen.includes(t.courseId)}
                onCheckedChange={(checked) =>
                  setChosen((prev) => (checked ? [...prev, t.courseId] : prev.filter((id) => id !== t.courseId)))
                }
              />
              {t.label}
            </Field>
          </FieldLabel>
        ))}
      </div>
      <FieldError>{error}</FieldError>
    </FieldSet>
  );
}

export function CopyExamDialog({ examId, targets }: { examId: number; targets: CopyTarget[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Copy aria-hidden data-icon="inline-start" />
          Копировать в группы
        </Button>
      }
      title="Копировать в группы"
      description="В каждом выбранном курсе появится такой же тест со всеми вопросами. Копии независимы: правки этого теста в них не переходят. Опубликованный тест копируется опубликованным."
      action={copyExamAction}
      submitLabel="Копировать"
    >
      {(state) => <CopyFields examId={examId} targets={targets} state={state} />}
    </FormDialog>
  );
}
