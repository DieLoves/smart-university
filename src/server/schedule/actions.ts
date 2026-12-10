"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { createLessonSchema, deleteLessonSchema, updateLessonSchema } from "./schemas";
import { createLesson, deleteLesson, updateLesson } from "./service";

const REVALIDATE = ["/admin/schedule", "/teacher/schedule", "/student/schedule"];

export async function createLessonAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: createLessonSchema,
    formData,
    run: async (actor, data) => {
      await createLesson(actor, data);
    },
    success: "Занятие добавлено",
    revalidate: REVALIDATE,
  });
}

export async function updateLessonAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: updateLessonSchema,
    formData,
    run: (actor, data) => updateLesson(actor, data),
    success: "Занятие сохранено",
    revalidate: REVALIDATE,
  });
}

export async function deleteLessonAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteLessonSchema,
    formData,
    run: (actor, { id }) => deleteLesson(actor, id),
    success: "Занятие удалено",
    revalidate: REVALIDATE,
  });
}
