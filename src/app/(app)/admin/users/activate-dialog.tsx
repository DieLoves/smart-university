"use client";

/*
 * Активация ждущей учётной записи: студенту нужен номер студбилета (подставлен тот, что указан при
 * регистрации), преподавателю — карточка из списка без учётной записи. Устроен как teacher-dialog.tsx.
 */

import { UserCheck } from "lucide-react";
import { activateUserAction } from "@/server/users/actions";
import { FormDialog } from "@/components/common/form-dialog";
import { SelectField, type Option } from "@/components/common/select-field";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type ActivateTarget = {
  id: number;
  email: string;
  role: "student" | "teacher" | "admin";
  pendingCardNo: string | null;
};

export function ActivateDialog({ user, teacherCards }: { user: ActivateTarget; teacherCards: Option[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm" aria-label={`Активировать ${user.email}`}>
          <UserCheck aria-hidden data-icon="inline-start" />
          Активировать
        </Button>
      }
      title="Активировать учётную запись"
      description={
        user.role === "student"
          ? `${user.email}: проверьте номер студенческого билета, к карточке студента с этим номером будет привязана запись.`
          : `${user.email}: выберите карточку преподавателя, к которой будет привязана запись.`
      }
      action={activateUserAction}
      submitLabel="Активировать"
    >
      {(state) => {
        const userError = state.fieldErrors?.userId?.[0];
        const cardError = state.fieldErrors?.cardNo?.[0];
        return (
          <>
            <input type="hidden" name="userId" value={user.id} />
            {userError ? <FieldError id={`activate-${user.id}-user-error`}>{userError}</FieldError> : null}
            {user.role === "student" ? (
              <Field data-invalid={cardError ? true : undefined}>
                <FieldLabel htmlFor={`activate-${user.id}-cardNo`}>Номер студенческого билета</FieldLabel>
                <Input
                  id={`activate-${user.id}-cardNo`}
                  name="cardNo"
                  defaultValue={user.pendingCardNo ?? ""}
                  autoComplete="off"
                  placeholder="SU-2026-00001"
                  aria-invalid={cardError ? true : undefined}
                  aria-describedby={cardError ? `activate-${user.id}-cardNo-error` : undefined}
                />
                <FieldError id={`activate-${user.id}-cardNo-error`}>{cardError}</FieldError>
              </Field>
            ) : (
              <SelectField
                id={`activate-${user.id}-teacherId`}
                name="teacherId"
                label="Карточка преподавателя"
                options={teacherCards}
                placeholder={teacherCards.length ? "Выберите карточку" : "Нет карточек без учётной записи"}
                disabled={teacherCards.length === 0}
                error={state.fieldErrors?.teacherId?.[0]}
              />
            )}
          </>
        );
      }}
    </FormDialog>
  );
}
