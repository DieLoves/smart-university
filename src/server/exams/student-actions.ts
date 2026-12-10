"use server";

import { redirect } from "next/navigation";
import { parseDbError } from "@/server/db-errors";
import { studentAction } from "@/server/role-action";
import type { FormState } from "@/server/forms";
import { attemptIdSchema, saveAnswerSchema, startExamSchema } from "./schemas";
import { finishAttempt, saveAnswer, startExam } from "./student";

const LISTS = ["/student/exams", "/student/attempts", "/student"];

/** Адрес страницы попытки. */
const attemptPath = (resultId: number | string) => `/student/exams/attempt/${resultId}`;

/** «Начать» / «Продолжить»: sp_start_exam даёт новую попытку или идущую, затем переход на её страницу. */
export async function startExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const started: { id?: number } = {};
  const state = await studentAction({
    operation: "save",
    schema: startExamSchema,
    formData,
    run: async (actor, { examId }) => {
      started.id = await startExam(actor, examId);
    },
    success: "Попытка начата",
    revalidate: LISTS,
  });
  // redirect() вне studentAction: это «исключение»-переход, его нельзя перехватывать.
  if (state.ok && started.id !== undefined) redirect(attemptPath(started.id));
  return state;
}

/** Ответ на вопрос; closed — попытка уже закрыта (время вышло или завершена в другой вкладке). */
export type SaveAnswerState = FormState & { closed?: boolean };

/**
 * Сохраняет выбор по одному вопросу (вызывается на каждое изменение). Страницу не перерисовывает:
 * выбор уже на экране. После дедлайна БД отвечает SU_EXAM_CLOSED — это отдаётся флагом closed,
 * чтобы страница показала «Время вышло» и перешла к результату.
 */
export async function saveAnswerAction(_prev: SaveAnswerState, formData: FormData): Promise<SaveAnswerState> {
  let closed = false;
  const state = await studentAction({
    operation: "save",
    schema: saveAnswerSchema,
    formData,
    run: async (actor, data) => {
      try {
        await saveAnswer(actor, data);
      } catch (e) {
        closed = parseDbError(e)?.code === "SU_EXAM_CLOSED";
        throw e;
      }
    },
    success: "Сохранено",
    revalidate: [],
  });
  return closed ? { ...state, closed } : state;
}

/** «Завершить» и автозавершение по таймеру: БД считает балл; страница попытки перерисуется результатом. */
export async function finishAttemptAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const resultId = formData.get("resultId");
  return studentAction({
    operation: "save",
    schema: attemptIdSchema,
    formData,
    run: async (actor, { resultId }) => {
      await finishAttempt(actor, resultId);
    },
    success: "Попытка завершена",
    revalidate: typeof resultId === "string" && /^\d+$/.test(resultId) ? [...LISTS, attemptPath(resultId)] : LISTS,
  });
}
