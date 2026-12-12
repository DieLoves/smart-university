"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { activateSchema, userIdSchema, userStatusSchema } from "./schemas";
import { activateUser, deleteUser, setStatus } from "./service";

export async function activateUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: activateSchema,
    formData,
    run: (actor, data) => activateUser(actor, data),
    success: "Учётная запись активирована",
    revalidate: ["/admin/users"],
  });
}

export async function setUserStatusAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: userStatusSchema,
    formData,
    run: async (actor, data) => {
      await setStatus(actor, data);
      return data.status === "blocked" ? "Пользователь заблокирован" : "Пользователь разблокирован";
    },
    success: "Статус изменён",
    revalidate: ["/admin/users"],
  });
}

export async function deleteUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: userIdSchema,
    formData,
    run: (actor, { userId }) => deleteUser(actor, userId),
    success: "Пользователь удалён",
    revalidate: ["/admin/users"],
  });
}
