"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/server/auth/session";
import { adminAction } from "@/server/admin-action";
import { teacherAction } from "@/server/role-action";
import { writeErrorState, type FormState } from "@/server/forms";
import { plural } from "@/lib/format";
import { adminSendSchema, markReadSchema, teacherSendSchema } from "./schemas";
import { markRead, sendAsAdmin, sendToGroupAsTeacher } from "./service";

export type { FormState };

const sent = (n: number) => `Отправлено: ${n} ${plural(n, ["получатель", "получателя", "получателей"])}`;

export async function sendGroupNotificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: teacherSendSchema,
    formData,
    run: async (actor, data) => sent(await sendToGroupAsTeacher(actor, data)),
    success: "Уведомление отправлено",
    revalidate: ["/teacher/notifications"],
  });
}

export async function broadcastNotificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: adminSendSchema,
    formData,
    run: async (actor, data) => sent(await sendAsAdmin(actor, data)),
    success: "Уведомление отправлено",
    revalidate: ["/admin/notifications"],
  });
}

/**
 * «Отметить прочитанным» / «Отметить все прочитанными» во входящих студента и преподавателя.
 * Обычная форма без состояния: после записи страница перерисовывается (revalidatePath).
 */
export async function markReadAction(formData: FormData): Promise<void> {
  const user = await requireRole("student", "teacher");
  const parsed = markReadSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return;
  try {
    await markRead({ userId: user.id, role: user.role }, parsed.data.id);
  } catch (e) {
    // Чужое уведомление (SU_FORBIDDEN) или удалённое — ничего не меняем; всё прочее — авария.
    writeErrorState(e);
    return;
  }
  revalidatePath(`/${user.role}`, "layout");
}
