"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { forgotPasswordAction, type FormState } from "@/server/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { linkClass, SubmitButton } from "../submit-button";

const initialState: FormState = {};

export function ForgotForm() {
  const [state, action] = useActionState(forgotPasswordAction, initialState);
  const [email, setEmail] = useState("");
  const errors = state.fieldErrors ?? {};

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (errors.email) inputRef.current?.focus();
  }, [state, errors.email]);

  // Ответ один и тот же, есть такой e-mail или нет: так по форме нельзя узнать, кто зарегистрирован.
  if (state.ok) {
    return (
      <div className="flex flex-col gap-6">
        <Alert>
          <MailCheck aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
        <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg", className: "h-10 w-full" })}>
          Ко входу
        </Link>
      </div>
    );
  }

  return (
    <form action={action} noValidate className="flex flex-col gap-6">
      <FieldGroup>
        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="email">E-mail</FieldLabel>
          <Input
            ref={inputRef}
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            placeholder="name@smartuni.local"
            className="h-10 bg-card"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
          <FieldError id="email-error">{errors.email?.[0]}</FieldError>
        </Field>
      </FieldGroup>

      <SubmitButton pendingText="Отправляем…">Получить ссылку</SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        Вспомнили пароль?{" "}
        <Link href="/login" className={linkClass}>
          Ко входу
        </Link>
      </p>
    </form>
  );
}
