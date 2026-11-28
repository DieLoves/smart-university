"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { classroomSchema, deleteSchema, subjectSchema } from "./schemas";
import { deleteClassroom, deleteSubject, saveClassroom, saveSubject } from "./service";

// Все действия — для useActionState: (prev, formData) => FormState. Без поля id запись создаётся,
// с id — изменяется; удаление ждёт только id.

export async function saveSubjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    schema: subjectSchema,
    formData,
    run: async (actor, data) => {
      await saveSubject(actor, data);
      return data.id ? "Дисциплина сохранена" : "Дисциплина добавлена";
    },
    success: "Дисциплина сохранена",
    unique: {
      subjects_name_key: { field: "name", message: "Дисциплина с таким названием уже есть" },
      subjects_code_key: { field: "code", message: "Дисциплина с таким кодом уже есть" },
    },
    revalidate: ["/admin/curricula"],
  });
}

export async function deleteSubjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteSubject(actor, id),
    success: "Дисциплина удалена",
    revalidate: ["/admin/curricula"],
  });
}

export async function saveClassroomAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    schema: classroomSchema,
    formData,
    run: async (actor, data) => {
      await saveClassroom(actor, data);
      return data.id ? "Аудитория сохранена" : "Аудитория добавлена";
    },
    success: "Аудитория сохранена",
    unique: { classrooms_name_key: { field: "name", message: "Аудитория с таким названием уже есть" } },
    revalidate: ["/admin/classrooms"],
  });
}

export async function deleteClassroomAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteClassroom(actor, id),
    success: "Аудитория удалена",
    revalidate: ["/admin/classrooms"],
  });
}
