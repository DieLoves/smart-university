"use client";

import { useActionState } from "react";
import { toast } from "sonner";
import { startExamAction } from "@/server/exams/student-actions";
import type { FormState } from "@/server/forms";
import { formErrorText } from "@/lib/form-errors";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * «Начать» / «Продолжить»: БД начинает новую попытку или отдаёт идущую, затем переход на её страницу.
 * Отказ БД («попытки закончились», «тест сейчас закрыт») — уведомлением.
 */
export function StartButton({ examId, title, resume }: { examId: number; title: string; resume: boolean }) {
  const [, action, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await startExamAction(prev, formData);
    if (!next.ok) toast.error(formErrorText(next) ?? "Не удалось начать тест");
    return next;
  }, {});
  const label = resume ? "Продолжить" : "Начать";
  return (
    <form action={action}>
      <input type="hidden" name="examId" value={examId} />
      <Button type="submit" size="sm" variant={resume ? "outline" : "default"} disabled={pending} aria-label={`${label}: ${title}`}>
        {pending ? <Spinner aria-hidden /> : null}
        {label}
      </Button>
    </form>
  );
}
