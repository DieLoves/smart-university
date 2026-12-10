"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { deleteSchema } from "@/lib/form-fields";
import { classroomSchema, curriculumSubjectSchema, subjectSchema } from "./schemas";
import {
  deleteClassroom,
  deleteCurriculumSubject,
  deleteSubject,
  saveClassroom,
  saveCurriculumSubject,
  saveSubject,
} from "./service";

// Все действия — для useActionState: (prev, formData) => FormState. Без поля id запись создаётся,
// с id — изменяется; удаление ждёт только id.

export async function saveSubjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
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
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteSubject(actor, id),
    success: "Дисциплина удалена",
    revalidate: ["/admin/curricula"],
  });
}

export async function saveClassroomAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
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
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteClassroom(actor, id),
    success: "Аудитория удалена",
    revalidate: ["/admin/classrooms"],
  });
}

export async function saveCurriculumSubjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: curriculumSubjectSchema,
    formData,
    run: async (actor, data) => {
      await saveCurriculumSubject(actor, data);
      return data.id ? "Изменения в плане сохранены" : "Дисциплина добавлена в план";
    },
    success: "Изменения в плане сохранены",
    unique: {
      curriculum_subjects_curriculum_id_subject_id_key: {
        field: "subjectId",
        message: "Дисциплина уже есть в этом семестре",
      },
    },
    revalidate: ["/admin/curricula"],
  });
}

export async function deleteCurriculumSubjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteCurriculumSubject(actor, id),
    success: "Дисциплина удалена из плана",
    revalidate: ["/admin/curricula"],
  });
}
