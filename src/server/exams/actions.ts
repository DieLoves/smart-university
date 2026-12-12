"use server";

import { redirect } from "next/navigation";
import { teacherAction } from "@/server/role-action";
import type { FormState } from "@/server/forms";
import { plural } from "@/lib/format";
import { copyExamSchema, examIdSchema, moveQuestionSchema, questionIdSchema, saveExamSchema, saveQuestionSchema } from "./schemas";
import { copyExam, deleteExam, deleteQuestion, moveQuestion, publishExam, saveExam, saveQuestion, unpublishExam } from "./service";

const REVALIDATE = ["/teacher/exams", "/student/courses"];

export async function saveExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const created: { id?: number } = {};
  const state = await teacherAction({
    operation: "save",
    schema: saveExamSchema,
    formData,
    run: async (actor, data) => {
      const id = await saveExam(actor, data);
      if (data.examId === undefined) created.id = id;
    },
    success: "Тест сохранён",
    revalidate: REVALIDATE,
  });
  // Новый тест сразу открывается в конструкторе; правка существующего возвращает обычный ответ формы.
  // redirect() вне teacherAction: это «исключение»-переход, его нельзя перехватывать.
  if (state.ok && created.id !== undefined) redirect(`/teacher/exams/${created.id}`);
  return state;
}

export async function saveQuestionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: saveQuestionSchema,
    formData,
    run: async (actor, data) => {
      await saveQuestion(actor, data);
    },
    success: "Вопрос сохранён",
    revalidate: REVALIDATE,
  });
}

export async function deleteQuestionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "delete",
    schema: questionIdSchema,
    formData,
    run: (actor, { id }) => deleteQuestion(actor, id),
    success: "Вопрос удалён",
    revalidate: REVALIDATE,
  });
}

export async function moveQuestionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: moveQuestionSchema,
    formData,
    run: (actor, { id, direction }) => moveQuestion(actor, id, direction),
    success: "Порядок изменён",
    revalidate: REVALIDATE,
  });
}

export async function deleteExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "delete",
    schema: examIdSchema,
    formData,
    run: (actor, { id }) => deleteExam(actor, id),
    success: "Тест удалён",
    revalidate: REVALIDATE,
  });
}

export async function publishExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: examIdSchema,
    formData,
    run: (actor, { id }) => publishExam(actor, id),
    success: "Тест опубликован",
    revalidate: REVALIDATE,
  });
}

export async function unpublishExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: examIdSchema,
    formData,
    run: (actor, { id }) => unpublishExam(actor, id),
    success: "Публикация снята",
    revalidate: REVALIDATE,
  });
}

export async function copyExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: copyExamSchema,
    formData,
    run: async (actor, data) => {
      const n = (await copyExam(actor, data)).length;
      return `${plural(n, ["Создана", "Созданы", "Создано"])} ${n} ${plural(n, ["копия", "копии", "копий"])}`;
    },
    success: "Копии созданы",
    revalidate: REVALIDATE,
  });
}
