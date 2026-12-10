"use server";

import { teacherAction } from "@/server/role-action";
import type { FormState } from "@/server/forms";
import { examIdSchema, moveQuestionSchema, questionIdSchema, saveExamSchema, saveQuestionSchema } from "./schemas";
import { deleteExam, deleteQuestion, moveQuestion, publishExam, saveExam, saveQuestion, unpublishExam } from "./service";

const REVALIDATE = ["/teacher/exams", "/student/exams"];

export async function saveExamAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: saveExamSchema,
    formData,
    run: async (actor, data) => {
      await saveExam(actor, data);
    },
    success: "Тест сохранён",
    revalidate: REVALIDATE,
  });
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
