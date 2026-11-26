"use client";

import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { resetPasswordAction, type FormState } from "@/server/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { linkClass, SubmitButton } from "../../submit-button";

const initialState: FormState = {};

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, initialState);
  const errors = state.fieldErrors ?? {};

  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.ok) return;
    const invalidField = formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    (invalidField ?? alertRef.current)?.focus();
  }, [state]);

  if (state.ok) {
    return (
      <div className="flex flex-col gap-6">
        <Alert>
          <CircleCheck aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
        <Link href="/login" className={buttonVariants({ size: "lg", className: "h-10 w-full" })}>
          Войти
        </Link>
      </div>
    );
  }

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-6">
      {/* Устаревшая или уже использованная ссылка: поля не помогут, нужен новый запрос. */}
      {state.message ? (
        <Alert ref={alertRef} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlert aria-hidden />
          <AlertDescription>
            <p>{state.message}</p>
            <Link href="/forgot-password" className={linkClass}>
              Запросить сброс заново
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      <input type="hidden" name="token" value={token} />

      <FieldGroup className="gap-5">
        <Field data-invalid={errors.password ? true : undefined}>
          <FieldLabel htmlFor="password">Новый пароль</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            className="h-10 bg-card"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "password-error" : "password-hint"}
          />
          {errors.password ? (
            <FieldError id="password-error">{errors.password[0]}</FieldError>
          ) : (
            <p id="password-hint" className="text-sm text-muted-foreground">
              Не короче 8 символов.
            </p>
          )}
        </Field>

        <Field data-invalid={errors.passwordConfirm ? true : undefined}>
          <FieldLabel htmlFor="passwordConfirm">Повторите пароль</FieldLabel>
          <Input
            id="passwordConfirm"
            name="passwordConfirm"
            type="password"
            autoComplete="new-password"
            className="h-10 bg-card"
            aria-invalid={errors.passwordConfirm ? true : undefined}
            aria-describedby={errors.passwordConfirm ? "passwordConfirm-error" : undefined}
          />
          <FieldError id="passwordConfirm-error">{errors.passwordConfirm?.[0]}</FieldError>
        </Field>
      </FieldGroup>

      <SubmitButton pendingText="Сохраняем…">Сохранить пароль</SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        <Link href="/login" className={linkClass}>
          Ко входу
        </Link>
      </p>
    </form>
  );
}
