"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { studentIdSchema, studentSchema, studentStatusSchema, transferSchema } from "./schemas";
import { archiveStudent, deleteStudent, restoreStudent, saveStudent, setStudentStatus, transferStudent } from "./service";

// Для useActionState: (prev, formData) => FormState. Без id запись создаётся, с id — изменяется.

export async function saveStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: studentSchema,
    formData,
    run: async (actor, data) => {
      await saveStudent(actor, data);
      // Карточка студента — динамический маршрут: сбрасываем её кэш по конкретному id.
      if (data.id) revalidatePath(`/admin/students/${data.id}`);
      return data.id ? "Студент сохранён" : "Студент добавлен";
    },
    success: "Студент сохранён",
    unique: { students_card_no_key: { field: "cardNo", message: "Студент с таким номером студбилета уже есть" } },
    revalidate: ["/admin/students"],
  });
}

// Действия карточки студента: скрытое поле id (и groupId / status). Карточка и список обновляются сами.
const cardPaths = (id: number) => ["/admin/students", `/admin/students/${id}`];

export async function archiveStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: studentIdSchema,
    formData,
    run: async (actor, { id }) => {
      await archiveStudent(actor, id);
      cardPaths(id).forEach((p) => revalidatePath(p));
    },
    success: "Студент отправлен в архив",
    revalidate: [],
  });
}

export async function restoreStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: studentIdSchema,
    formData,
    run: async (actor, { id }) => {
      await restoreStudent(actor, id);
      cardPaths(id).forEach((p) => revalidatePath(p));
    },
    success: "Студент восстановлен",
    revalidate: [],
  });
}

export async function transferStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: transferSchema,
    formData,
    run: async (actor, { id, groupId }) => {
      await transferStudent(actor, id, groupId);
      cardPaths(id).forEach((p) => revalidatePath(p));
    },
    success: "Студент переведён",
    revalidate: [],
  });
}

export async function setStudentStatusAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: studentStatusSchema,
    formData,
    run: async (actor, { id, status }) => {
      await setStudentStatus(actor, id, status);
      cardPaths(id).forEach((p) => revalidatePath(p));
    },
    success: "Статус изменён",
    revalidate: [],
  });
}

/** Удаление навсегда: карточки больше нет, поэтому после успеха — назад к списку студентов. */
export async function deleteStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const state = await adminAction({
    operation: "delete",
    schema: studentIdSchema,
    formData,
    run: (actor, { id }) => deleteStudent(actor, id),
    success: "Студент удалён",
    revalidate: ["/admin/students"],
  });
  if (state.ok) redirect("/admin/students");
  return state;
}
