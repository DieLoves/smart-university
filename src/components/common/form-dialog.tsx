"use client";

/*
 * Диалог с формой: «Добавить факультет», «Изменить группу» и т. п. Устроен как эталон
 * src/app/(auth)/login/login-form.tsx: useActionState → серверное действие (обычно через
 * adminAction) → FormState обратно. При успехе диалог закрывается и показывает уведомление,
 * а список на странице уже обновлён: действие вызвало revalidatePath.
 *
 *   <FormDialog trigger={<Button>Добавить</Button>} title="Новый факультет" action={createFacultyAction}>
 *     {(state) => (
 *       <Field data-invalid={state.fieldErrors?.code ? true : undefined}>
 *         <FieldLabel htmlFor="code">Код</FieldLabel>
 *         <Input id="code" name="code" aria-invalid={…} aria-describedby={…} />
 *         <FieldError id="code-error">{state.fieldErrors?.code?.[0]}</FieldError>
 *       </Field>
 *     )}
 *   </FormDialog>
 */

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import type { FormState } from "@/server/forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";

type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

type FormDialogProps = {
  /** Кнопка, открывающая диалог (например, <Button>Добавить</Button>). */
  trigger: ReactElement;
  title: string;
  description?: string;
  action: FormAction;
  submitLabel?: string;
  /** Поля формы. Получают последний ответ сервера, чтобы показать ошибки под полями. */
  children: (state: FormState) => ReactNode;
};

export function FormDialog({ trigger, title, description, action, submitLabel = "Сохранить", children }: FormDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {/* Форма — отдельный компонент внутри DialogContent: закрытый диалог её размонтирует, и при
            следующем открытии ошибки прошлой попытки не всплывают. */}
        <DialogForm action={action} submitLabel={submitLabel} onDone={() => setOpen(false)}>
          {children}
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}

const initialState: FormState = {};

/**
 * Сама форма диалога (ошибки, поля, «Отмена» / «Сохранить»). Отдельно — для диалогов, где форма лишь
 * часть содержимого: например, вкладка «Отметка» в диалоге ячейки журнала рядом с вкладкой «История».
 */
export function DialogForm({
  action,
  submitLabel,
  onDone,
  children,
}: {
  action: FormAction;
  submitLabel: string;
  onDone: () => void;
  children: (state: FormState) => ReactNode;
}) {
  // Обёртка над серверным действием: успех закрывает диалог и показывает тост.
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next.ok) {
      onDone();
      toast.success(next.message ?? "Сохранено");
    }
    return next;
  }, initialState);

  // Отправляем через onSubmit, а не <form action>: так React не очищает поля после ответа, и при
  // ошибке пользователь видит свой ввод, а не пустую (или исходную) форму.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  // Как в login-form: после ответа с ошибкой фокус — на первое неверное поле или на общее сообщение.
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state === initialState || state.ok) return;
    const invalidField = formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    (invalidField ?? alertRef.current)?.focus();
  }, [state]);

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {/* Общая ошибка: правило БД (SU_…), «есть связанные записи», «такая запись уже есть». */}
      {state.message && !state.ok ? (
        <Alert ref={alertRef} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlert aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup className="gap-4">{children(state)}</FieldGroup>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Отмена</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? (
            <>
              <Spinner aria-hidden />
              Сохраняем…
            </>
          ) : (
            submitLabel
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
