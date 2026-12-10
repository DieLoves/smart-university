"use server";

import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { deleteSchema } from "@/lib/form-fields";
import { teacherSchema } from "./schemas";
import { deleteTeacher, saveTeacher } from "./service";

// Для useActionState: (prev, formData) => FormState. Без id запись создаётся, с id — изменяется.

export async function saveTeacherAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: teacherSchema,
    formData,
    run: async (actor, data) => {
      await saveTeacher(actor, data);
      // Карточка преподавателя — динамический маршрут: сбрасываем её кэш по конкретному id.
      if (data.id) revalidatePath(`/admin/teachers/${data.id}`);
      return data.id ? "Преподаватель сохранён" : "Преподаватель добавлен";
    },
    success: "Преподаватель сохранён",
    unique: { teachers_email_key: { field: "email", message: "Преподаватель с таким e-mail уже есть" } },
    revalidate: ["/admin/teachers"],
  });
}

export async function deleteTeacherAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteSchema,
    formData,
    run: (actor, { id }) => deleteTeacher(actor, id),
    success: "Преподаватель удалён",
    revalidate: ["/admin/teachers"],
  });
}
