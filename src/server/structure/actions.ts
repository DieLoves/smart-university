"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { deleteSchema } from "@/lib/form-fields";
import { facultySchema, groupSchema, specialtySchema } from "./schemas";
import { deleteFaculty, deleteGroup, deleteSpecialty, saveFaculty, saveGroup, saveSpecialty } from "./service";

// Все действия — для useActionState: (prev, formData) => FormState. Сохранение без поля id создаёт
// запись, с id — изменяет; удаление ждёт только id. Страница /admin/structure обновляется сама.
const revalidate = ["/admin/structure"];

export async function saveFacultyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: facultySchema,
    formData,
    run: async (actor, data) => {
      await saveFaculty(actor, data);
      return data.id ? "Факультет сохранён" : "Факультет добавлен";
    },
    success: "Факультет сохранён",
    unique: {
      faculties_code_key: { field: "code", message: "Факультет с таким кодом уже есть" },
      faculties_name_key: { field: "name", message: "Факультет с таким названием уже есть" },
    },
    revalidate,
  });
}

export async function deleteFacultyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteFaculty(actor, id),
    success: "Факультет удалён",
    revalidate,
  });
}

export async function saveSpecialtyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: specialtySchema,
    formData,
    run: async (actor, data) => {
      await saveSpecialty(actor, data);
      return data.id ? "Специальность сохранена" : "Специальность добавлена";
    },
    success: "Специальность сохранена",
    unique: { specialties_code_key: { field: "code", message: "Специальность с таким кодом уже есть" } },
    revalidate,
  });
}

export async function deleteSpecialtyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteSpecialty(actor, id),
    success: "Специальность удалена",
    revalidate,
  });
}

export async function saveGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: groupSchema,
    formData,
    run: async (actor, data) => {
      await saveGroup(actor, data);
      return data.id ? "Группа сохранена" : "Группа добавлена";
    },
    success: "Группа сохранена",
    unique: { groups_name_key: { field: "name", message: "Группа с таким названием уже есть" } },
    revalidate,
  });
}

export async function deleteGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteGroup(actor, id),
    success: "Группа удалена",
    revalidate,
  });
}
