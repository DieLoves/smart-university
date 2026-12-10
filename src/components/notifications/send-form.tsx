"use client";

import { createContext, startTransition, use, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, Send } from "lucide-react";
import { toast } from "sonner";
import { broadcastNotificationAction, sendGroupNotificationAction, type FormState } from "@/server/notifications/actions";
import { AUDIENCES, type Audience } from "@/server/notifications/constants";
import { SelectField, type Option } from "@/components/common/select-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

/*
 * Формы отправки уведомления — два явных варианта на общем каркасе:
 *   <GroupNotificationForm groups={…} />     преподаватель: одна из своих групп;
 *   <BroadcastNotificationForm groups={…} /> администратор: роль, все, группа или один e-mail.
 * Каркас (NotificationForm) отвечает за отправку, тост, общую ошибку, тему и текст; поля получателей
 * приходят детьми и берут свои ошибки из контекста.
 */

type SendAction = (prev: FormState, formData: FormData) => Promise<FormState>;
type FieldErrors = Record<string, string[] | undefined>;

const FieldErrorsContext = createContext<FieldErrors>({});
const initialState: FormState = {};

export function GroupNotificationForm({ groups }: { groups: Option[] }) {
  return (
    <NotificationForm action={sendGroupNotificationAction}>
      <GroupField groups={groups} />
    </NotificationForm>
  );
}

export function BroadcastNotificationForm({ groups }: { groups: Option[] }) {
  return (
    <NotificationForm action={broadcastNotificationAction}>
      <AudienceFields groups={groups} />
    </NotificationForm>
  );
}

function NotificationForm({ action, children }: { action: SendAction; children: ReactNode }) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const errors: FieldErrors = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state === initialState) return;
    if (state.ok) {
      formRef.current?.reset();
      toast.success(state.message ?? "Уведомление отправлено");
    } else {
      formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
  }, [state]);

  // Через onSubmit, а не <form action>: иначе React очищает поля и после ошибки (как в FormDialog).
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex max-w-xl flex-col gap-5">
      {state.message && !state.ok ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}
      <FieldErrorsContext value={errors}>
        <FieldGroup className="gap-4">
          {children}
          <TextField name="title" label="Тема" maxLength={120} />
          <TextAreaField name="body" label="Текст" maxLength={2000} />
        </FieldGroup>
      </FieldErrorsContext>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner aria-hidden /> : <Send aria-hidden />}
          {pending ? "Отправляем…" : "Отправить"}
        </Button>
      </div>
    </form>
  );
}

function GroupField({ groups }: { groups: Option[] }) {
  const errors = use(FieldErrorsContext);
  return <SelectField id="groupId" name="groupId" label="Группа" options={groups} error={errors.groupId?.[0]} placeholder="Выберите группу" />;
}

const AUDIENCE_OPTIONS = Object.entries(AUDIENCES).map(([value, label]) => ({ value, label }));

/** «Кому» и зависящее от него поле: группа или e-mail. */
function AudienceFields({ groups }: { groups: Option[] }) {
  const errors = use(FieldErrorsContext);
  const [audience, setAudience] = useState<Audience>("students");
  return (
    <>
      <Field data-invalid={errors.audience ? true : undefined}>
        <FieldLabel htmlFor="audience">Кому</FieldLabel>
        <Select name="audience" items={AUDIENCE_OPTIONS} value={audience} onValueChange={(v) => setAudience((v as Audience) ?? "students")}>
          <SelectTrigger id="audience" className="w-full" aria-invalid={errors.audience ? true : undefined}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AUDIENCE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError>{errors.audience?.[0]}</FieldError>
      </Field>
      {audience === "group" ? <GroupField groups={groups} /> : null}
      {audience === "user" ? <TextField name="email" label="E-mail получателя" type="email" /> : null}
    </>
  );
}

/** Ошибка поля из контекста формы и связанные с ней aria-атрибуты. */
function useFieldError(name: string) {
  const error = use(FieldErrorsContext)[name]?.[0];
  const aria = {
    id: name,
    name,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${name}-error` : undefined,
  } as const;
  return { error, aria };
}

function TextField({ name, label, maxLength, type }: { name: string; label: string; maxLength?: number; type?: "email" }) {
  const { error, aria } = useFieldError(name);
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input type={type} autoComplete={type ? "off" : undefined} maxLength={maxLength} {...aria} />
      <FieldError id={`${name}-error`}>{error}</FieldError>
    </Field>
  );
}

function TextAreaField({ name, label, maxLength }: { name: string; label: string; maxLength?: number }) {
  const { error, aria } = useFieldError(name);
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Textarea rows={4} maxLength={maxLength} {...aria} />
      <FieldError id={`${name}-error`}>{error}</FieldError>
    </Field>
  );
}
