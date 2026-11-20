"use client";

/*
 * ЭТАЛОН формы (задание F01 и все следующие формы смотрят сюда).
 *
 * Схема: <form action> → Server Action (src/server/auth/actions.ts) → zod-проверка на сервере →
 * FormState обратно в форму. Клиент ничего не валидирует сам: единственный источник правды — схема
 * zod на сервере, поэтому сообщения об ошибках одинаковые при любом способе отправки.
 */

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { loginAction, type FormState } from "@/server/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

// Начальное состояние формы: ни ошибок, ни сообщения. Объявлено вне компонента — один объект на все рендеры.
const initialState: FormState = {};

export function LoginForm() {
  // useActionState связывает форму с серверным действием:
  // - state   — то, что действие вернуло в прошлый раз (FormState);
  // - action  — функция для <form action>; React сам соберёт FormData;
  // - pending — true, пока запрос в пути (для кнопки и спиннера).
  // При успехе loginAction вызывает redirect() на дашборд роли, и форма просто уходит со страницы.
  const [state, action, pending] = useActionState(loginAction, initialState);

  // E-mail — КОНТРОЛИРУЕМОЕ поле (значение в useState). После отправки React 19 сбрасывает
  // неконтролируемые поля формы, а стирать e-mail при неверном пароле неудобно.
  // Пароль — НЕКОНТРОЛИРУЕМЫЙ: его сброс после ошибки как раз уместен.
  const [email, setEmail] = useState("");

  // Ошибки полей от zod: { email?: string[], password?: string[] }. Показываем первую под полем.
  const errors = state.fieldErrors ?? {};

  // После неудачной отправки переводим фокус: на первое поле с ошибкой, а если ошибки полей нет
  // (неверный пароль) — на общее сообщение. Так с клавиатуры не нужно искать, что исправлять, а
  // экранный диктор зачитывает ошибку даже при повторе того же текста: role="alert" сам по себе
  // молчит, если сообщение не изменилось, а переход фокуса озвучивается всегда.
  // Эффект срабатывает на каждый ответ сервера: action каждый раз возвращает новый объект state.
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const invalidField = formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    (invalidField ?? alertRef.current)?.focus();
  }, [state]);

  return (
    // noValidate отключает всплывающие подсказки браузера: они на языке браузера и выглядят
    // по-разному. Проверяет сервер, а ошибки мы рисуем сами, под полями.
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-6">
      {/* Общая ошибка формы (неверный пароль, учётная запись не активна). role="alert" у Alert
          зачитывает её при появлении; tabIndex={-1} позволяет переводить на неё фокус из кода
          (см. эффект выше), не добавляя лишнюю остановку при обходе Tab. */}
      {state.message && !state.ok ? (
        <Alert ref={alertRef} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlert aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup className="gap-5">
        {/* data-invalid красит подпись поля; aria-invalid красит рамку и сообщает диктору об ошибке;
            aria-describedby связывает поле с текстом ошибки под ним. */}
        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="email">E-mail</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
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

        <Field data-invalid={errors.password ? true : undefined}>
          <div className="flex items-center justify-between gap-3">
            <FieldLabel htmlFor="password">Пароль</FieldLabel>
            <Link
              href="/forgot-password"
              className="rounded-sm text-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Забыли пароль?
            </Link>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            className="h-10 bg-card"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "password-error" : undefined}
          />
          <FieldError id="password-error">{errors.password?.[0]}</FieldError>
        </Field>
      </FieldGroup>

      {/* Пока запрос в пути, кнопка заблокирована (нет двойной отправки) и показывает, что идёт работа. */}
      <Button type="submit" size="lg" className="h-10 w-full" disabled={pending}>
        {pending ? (
          <>
            <Spinner aria-hidden />
            Входим…
          </>
        ) : (
          "Войти"
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Нет учётной записи?{" "}
        <Link
          href="/register"
          className="rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Зарегистрироваться
        </Link>
      </p>
    </form>
  );
}
