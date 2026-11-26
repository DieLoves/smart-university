"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { registerAction, type FormState } from "@/server/auth/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { linkClass, SubmitButton } from "../submit-button";

const initialState: FormState = {};

type Role = "student" | "teacher";

// Поля, которые должны пережить ошибку сервера: React 19 сбрасывает неконтролируемые поля после
// отправки через action, поэтому они живут в useState. Пароли — неконтролируемые: их сброс уместен.
const EMPTY = { lastName: "", firstName: "", middleName: "", email: "", cardNo: "" };
type Values = typeof EMPTY;

export function RegisterForm() {
  const [state, action] = useActionState(registerAction, initialState);
  const [values, setValues] = useState<Values>(EMPTY);
  const [role, setRole] = useState<Role>("student");
  const errors = state.fieldErrors ?? {};

  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.ok) return;
    const invalidField = formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    (invalidField ?? alertRef.current)?.focus();
  }, [state]);

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setValues((v) => ({ ...v, [name]: value }));
  };

  // Общие атрибуты текстового поля: имя, значение, связь с ошибкой.
  const field = (name: keyof Values) => ({
    id: name,
    name,
    value: values[name],
    onChange,
    className: "h-10 bg-card",
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  if (state.ok) {
    return (
      <div className="flex flex-col gap-6">
        <Alert>
          <CircleCheck aria-hidden />
          <AlertDescription>
            <p className="font-medium text-foreground">Заявка отправлена, дождитесь активации</p>
            <p>Администратор проверит данные и активирует учётную запись. После этого войдите с указанным e-mail и паролем.</p>
          </AlertDescription>
        </Alert>
        <Link href="/login" className={buttonVariants({ size: "lg", className: "h-10 w-full" })}>
          Ко входу
        </Link>
      </div>
    );
  }

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-6">
      {state.message ? (
        <Alert ref={alertRef} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlert aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup className="gap-5">
        <FieldSet className="gap-3">
          <FieldLegend variant="label">Я регистрируюсь как</FieldLegend>
          <RadioGroup
            name="role"
            value={role}
            onValueChange={(value) => setRole(value as Role)}
            className="grid-cols-2"
            aria-invalid={errors.role ? true : undefined}
            aria-describedby={errors.role ? "role-error" : undefined}
          >
            <FieldLabel htmlFor="role-student">
              <Field orientation="horizontal">
                <RadioGroupItem id="role-student" value="student" />
                Студент
              </Field>
            </FieldLabel>
            <FieldLabel htmlFor="role-teacher">
              <Field orientation="horizontal">
                <RadioGroupItem id="role-teacher" value="teacher" />
                Преподаватель
              </Field>
            </FieldLabel>
          </RadioGroup>
          <FieldError id="role-error">{errors.role?.[0]}</FieldError>
        </FieldSet>

        <Field data-invalid={errors.lastName ? true : undefined}>
          <FieldLabel htmlFor="lastName">Фамилия</FieldLabel>
          <Input {...field("lastName")} autoComplete="family-name" />
          <FieldError id="lastName-error">{errors.lastName?.[0]}</FieldError>
        </Field>

        <Field data-invalid={errors.firstName ? true : undefined}>
          <FieldLabel htmlFor="firstName">Имя</FieldLabel>
          <Input {...field("firstName")} autoComplete="given-name" />
          <FieldError id="firstName-error">{errors.firstName?.[0]}</FieldError>
        </Field>

        <Field data-invalid={errors.middleName ? true : undefined}>
          <FieldLabel htmlFor="middleName">
            Отчество <span className="font-normal text-muted-foreground">(если есть)</span>
          </FieldLabel>
          <Input {...field("middleName")} autoComplete="additional-name" />
          <FieldError id="middleName-error">{errors.middleName?.[0]}</FieldError>
        </Field>

        {/* Номер студбилета нужен только студенту: при выборе «Преподаватель» поле исчезает и не уходит
            в FormData. Значение в state сохраняется, так что при возврате к «Студенту» оно на месте. */}
        {role === "student" ? (
          <Field data-invalid={errors.cardNo ? true : undefined}>
            <FieldLabel htmlFor="cardNo">№ студенческого билета</FieldLabel>
            <Input {...field("cardNo")} autoComplete="off" spellCheck={false} />
            <FieldError id="cardNo-error">{errors.cardNo?.[0]}</FieldError>
          </Field>
        ) : null}

        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="email">E-mail</FieldLabel>
          <Input
            {...field("email")}
            type="email"
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            placeholder="name@smartuni.local"
          />
          <FieldError id="email-error">{errors.email?.[0]}</FieldError>
        </Field>

        <Field data-invalid={errors.password ? true : undefined}>
          <FieldLabel htmlFor="password">Пароль</FieldLabel>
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

      <SubmitButton pendingText="Отправляем…">Отправить заявку</SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        Уже есть учётная запись?{" "}
        <Link href="/login" className={linkClass}>
          Войти
        </Link>
      </p>
    </form>
  );
}
