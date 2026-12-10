"use client";

/*
 * Прохождение попытки. Каждое изменение ответа сразу уходит на сервер (saveAnswerAction заменяет выбор по
 * вопросу целиком), поэтому перезагрузка страницы ничего не теряет. Серверные действия клиент Next
 * отправляет по одному (docs: 01-app/02-guides/server-actions.md, «Sequential dispatch on the client»):
 * последнее изменение вопроса записывается последним, а «Завершить» — после всех сохранений.
 *
 * Время и дедлайн решает БД: после дедлайна она отклоняет ответ (SU_EXAM_CLOSED) — тогда показываем
 * «Время вышло» и завершаем попытку; таймер на нуле делает то же самое. Завершённую попытку страница
 * (серверная) показывает уже результатом.
 */

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Clock } from "lucide-react";
import { toast } from "sonner";
import { attemptClockAction, finishAttemptAction, saveAnswerAction } from "@/server/exams/student-actions";
import type { AttemptQuestion } from "@/server/exams/student";
import { formErrorText } from "@/lib/form-errors";
import { plural } from "@/lib/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Timer } from "./timer";

type SaveStatus = "saving" | "saved" | "error";

const SAVE_LABELS: Record<SaveStatus, string> = {
  saving: "Сохранение…",
  saved: "Сохранено",
  error: "Не сохранено",
};

const pointsText = (n: number) => `${n} ${plural(n, ["балл", "балла", "баллов"])}`;

export function AttemptForm({
  resultId,
  questions,
  initialSelected,
  remainingMs,
}: {
  resultId: number;
  questions: AttemptQuestion[];
  initialSelected: Record<number, number[]>;
  remainingMs: number;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(initialSelected);
  const [saveStatus, setSaveStatus] = useState<Record<number, SaveStatus>>({});
  const [timeOver, setTimeOver] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string>();
  // Номер последнего изменения по вопросу: ответ на устаревшее сохранение метку не трогает.
  const versions = useRef<Record<number, number>>({});
  const finishStarted = useRef(false);
  // Таймер и несколько отклонённых сохранений могут сообщить о конце времени одновременно.
  const expiryAnnounced = useRef(false);

  const locked = timeOver || finishing;
  const unanswered = questions.filter((q) => !selected[q.questionId]?.length).length;

  async function finish() {
    if (finishStarted.current) return;
    finishStarted.current = true;
    setFinishing(true);
    setError(undefined);
    const fd = new FormData();
    fd.set("resultId", String(resultId));
    const state = await finishAttemptAction({}, fd);
    // Успех: сервер перерисовывает страницу результатом, эта форма исчезает.
    if (!state.ok) {
      finishStarted.current = false;
      setFinishing(false);
      setError(formErrorText(state) ?? "Не удалось завершить попытку");
    }
  }

  /** Сверка таймера с БД; попытка уже не идёт — перерисовать страницу с сервера (там будет результат). */
  async function resyncClock(): Promise<number | null> {
    const clock = await attemptClockAction(resultId);
    if (!clock.closed) return clock.remainingMs;
    router.refresh();
    return null;
  }

  /** Время вышло (таймер на нуле или БД отклонила сохранение): уведомление — один раз, завершение — как в finish(). */
  function expire() {
    setTimeOver(true);
    if (!expiryAnnounced.current) {
      expiryAnnounced.current = true;
      toast.info("Время вышло");
    }
    void finish();
  }

  async function change(questionId: number, answerIds: number[]) {
    if (locked) return;
    setSelected((prev) => ({ ...prev, [questionId]: answerIds }));
    const version = (versions.current[questionId] ?? 0) + 1;
    versions.current[questionId] = version;
    setSaveStatus((prev) => ({ ...prev, [questionId]: "saving" }));

    const fd = new FormData();
    fd.set("resultId", String(resultId));
    fd.set("questionId", String(questionId));
    fd.set("answerIds", answerIds.join(","));
    const state = await saveAnswerAction({}, fd);
    if (state.closed) {
      setSaveStatus((prev) => ({ ...prev, [questionId]: "error" }));
      expire();
      return;
    }
    if (versions.current[questionId] !== version) return;
    setSaveStatus((prev) => ({ ...prev, [questionId]: state.ok ? "saved" : "error" }));
    if (!state.ok) toast.error(formErrorText(state) ?? "Не удалось сохранить ответ");
  }

  const finishButton = (
    <Button disabled={locked}>
      {finishing ? <Spinner aria-hidden /> : null}
      Завершить
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3">
        <p className="text-sm text-muted-foreground">
          Отвечено {questions.length - unanswered} из {questions.length}
        </p>
        <div className="flex items-center gap-4">
          {timeOver ? null : <Timer remainingMs={remainingMs} onExpire={expire} resync={resyncClock} />}
          {unanswered > 0 ? (
            <AlertDialog>
              <AlertDialogTrigger render={finishButton} />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Завершить попытку?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {unanswered === questions.length
                      ? "Вы не ответили ни на один вопрос."
                      : `Без ответа ${unanswered} ${plural(unanswered, ["вопрос", "вопроса", "вопросов"])}.`}{" "}
                    После завершения ответы изменить нельзя.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Вернуться к ответам</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void finish()} disabled={finishing}>
                    Завершить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button onClick={() => void finish()} disabled={locked}>
              {finishing ? <Spinner aria-hidden /> : null}
              Завершить
            </Button>
          )}
        </div>
      </div>

      {timeOver ? (
        <Alert>
          <Clock aria-hidden />
          <AlertTitle>Время вышло</AlertTitle>
          <AlertDescription>Ответы больше не принимаются, попытка завершается.</AlertDescription>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <ol className="flex flex-col gap-3">
        {questions.map((q, i) => {
          const chosen = selected[q.questionId] ?? [];
          const status = saveStatus[q.questionId];
          const legendId = `q-${q.questionId}`;
          return (
            <li key={q.questionId}>
              <Card className="gap-3 px-5">
                <FieldSet className="gap-3" disabled={locked}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span>
                      Вопрос {i + 1} из {questions.length} · {pointsText(q.points)} ·{" "}
                      {q.type === "single" ? "один ответ" : "несколько ответов"}
                    </span>
                    <span aria-live="polite" className={status === "error" ? "text-destructive" : undefined}>
                      {status ? SAVE_LABELS[status] : ""}
                    </span>
                  </div>
                  <FieldLegend id={legendId} className="text-base font-medium">
                    {q.text}
                  </FieldLegend>
                  {q.type === "single" ? (
                    <RadioGroup
                      aria-labelledby={legendId}
                      value={chosen[0] === undefined ? "" : String(chosen[0])}
                      onValueChange={(value) => void change(q.questionId, [Number(value)])}
                      disabled={locked}
                    >
                      {q.answers.map((a) => (
                        <FieldLabel key={a.answerId} htmlFor={`a-${a.answerId}`}>
                          <Field orientation="horizontal">
                            <RadioGroupItem id={`a-${a.answerId}`} value={String(a.answerId)} />
                            {a.text}
                          </Field>
                        </FieldLabel>
                      ))}
                    </RadioGroup>
                  ) : (
                    <div role="group" aria-labelledby={legendId} className="grid gap-2">
                      {q.answers.map((a) => (
                        <FieldLabel key={a.answerId} htmlFor={`a-${a.answerId}`}>
                          <Field orientation="horizontal">
                            <Checkbox
                              id={`a-${a.answerId}`}
                              checked={chosen.includes(a.answerId)}
                              disabled={locked}
                              onCheckedChange={(checked) =>
                                void change(
                                  q.questionId,
                                  checked ? [...chosen, a.answerId] : chosen.filter((id) => id !== a.answerId),
                                )
                              }
                            />
                            {a.text}
                          </Field>
                        </FieldLabel>
                      ))}
                    </div>
                  )}
                </FieldSet>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
