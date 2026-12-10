"use client";

import { useActionState, useEffect, useRef } from "react";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { changePasswordAction, type FormState } from "@/server/auth/actions";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const initialState: FormState = {};

const FIELDS = [
  { name: "oldPassword", label: "Текущий пароль", autoComplete: "current-password" },
  { name: "password", label: "Новый пароль", autoComplete: "new-password", hint: "Не короче 8 символов." },
  { name: "passwordConfirm", label: "Повторите новый пароль", autoComplete: "new-password" },
] as const;

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, initialState);
  const errors = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state === initialState) return;
    if (state.ok) {
      formRef.current?.reset();
      toast.success(state.message ?? "Пароль изменён");
    } else {
      formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
  }, [state]);

  return (
    <form ref={formRef} action={action} noValidate className="flex max-w-md flex-col gap-5">
      <FieldGroup className="gap-4">
        {FIELDS.map((f) => {
          const error = errors[f.name]?.[0];
          return (
            <Field key={f.name} data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
              <Input
                id={f.name}
                name={f.name}
                type="password"
                autoComplete={f.autoComplete}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${f.name}-error` : undefined}
              />
              <FieldError id={`${f.name}-error`}>{error}</FieldError>
            </Field>
          );
        })}
      </FieldGroup>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? (
            <>
              <Spinner aria-hidden />
              Сохраняем…
            </>
          ) : (
            "Сменить пароль"
          )}
        </Button>
        {state.ok ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <CircleCheck aria-hidden className="size-4" />
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
