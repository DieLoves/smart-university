"use client";

/*
 * Подтверждение опасного действия: «Удалить факультет?», «Отправить в архив?». Внутри — маленькая
 * форма из скрытых полей (обычно id), её получает то же серверное действие, что и обычная форма.
 * Ошибка БД («Нельзя удалить: есть связанные записи») показывается прямо в окне; успех закрывает
 * окно и показывает уведомление.
 *
 *   <ConfirmAction
 *     trigger={<Button variant="ghost" size="sm">Удалить</Button>}
 *     title="Удалить факультет?"
 *     description="Факультет «ФИТ» будет удалён без возможности восстановления."
 *     confirmLabel="Удалить"
 *     action={deleteFacultyAction}
 *     hidden={{ id: String(faculty.id) }}
 *     destructive
 *   />
 */

import { useActionState, useState, type ReactElement } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import type { FormState } from "@/server/forms";
import { formErrorText } from "@/lib/form-errors";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";

type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

type ConfirmActionProps = {
  /** Кнопка, открывающая окно подтверждения. */
  trigger: ReactElement;
  title: string;
  description: string;
  confirmLabel: string;
  action: FormAction;
  /** Скрытые поля формы: { id: "12" } → <input type="hidden" name="id" value="12">. */
  hidden?: Record<string, string>;
  /** Красная кнопка подтверждения — для удаления и прочего необратимого. */
  destructive?: boolean;
};

export function ConfirmAction(props: ConfirmActionProps) {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={props.trigger} />
      <AlertDialogContent>
        {/* Как в FormDialog: форма размонтируется при закрытии, старая ошибка не остаётся. */}
        <ConfirmForm {...props} onDone={() => setOpen(false)} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

const initialState: FormState = {};

function ConfirmForm({
  title,
  description,
  confirmLabel,
  action,
  hidden = {},
  destructive = false,
  onDone,
}: ConfirmActionProps & { onDone: () => void }) {
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next.ok) {
      onDone();
      toast.success(next.message ?? "Готово");
    }
    return next;
  }, initialState);

  const errorText = formErrorText(state);

  return (
    // Здесь <form action> подходит: видимых полей нет, сбрасывать нечего.
    <form action={formAction} className="contents">
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>

      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      {errorText ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      <AlertDialogFooter>
        <AlertDialogCancel type="button">Отмена</AlertDialogCancel>
        <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
          {pending ? (
            <>
              <Spinner aria-hidden />
              Выполняем…
            </>
          ) : (
            confirmLabel
          )}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
