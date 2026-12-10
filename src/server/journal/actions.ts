"use server";

import { requireRole } from "@/server/auth/session";
import { teacherAction } from "@/server/role-action";
import type { FormState } from "@/server/forms";
import { formatDateTime } from "@/lib/format";
import { getCellHistory } from "./queries";
import { cellRefSchema, lessonTopicSchema, saveCellSchema } from "./schemas";
import { saveCell, setLessonTopic } from "./service";

const REVALIDATE = ["/teacher/gradebook", "/teacher/courses", "/student/grades", "/student"];

export async function saveCellAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: saveCellSchema,
    formData,
    run: (actor, data) => saveCell(actor, data),
    success: "Сохранено",
    revalidate: REVALIDATE,
  });
}

export async function setLessonTopicAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: lessonTopicSchema,
    formData,
    run: (actor, data) => setLessonTopic(actor, data),
    success: "Тема сохранена",
    revalidate: REVALIDATE,
  });
}

/** Запись истории ячейки для диалога: дата уже в APP_TIMEZONE (часовой пояс браузеру не известен). */
export type CellHistoryItem = { at: string; actor: string | null; text: string };
export type CellHistoryResult = { ok: true; entries: CellHistoryItem[] } | { ok: false; message: string };

/**
 * История ячейки для вкладки «История» диалога журнала. Только чтение: преподаватель берётся из
 * сессии, а getCellHistory отдаёт null для чужого курса или занятия не этого курса.
 */
export async function cellHistoryAction(ref: { courseId: number; lessonId: number; studentId: number }): Promise<CellHistoryResult> {
  const user = await requireRole("teacher");
  const parsed = cellRefSchema.safeParse(ref);
  const entries = parsed.success ? await getCellHistory(user.id, parsed.data) : null;
  if (!entries) return { ok: false, message: "Ячейка не найдена" };
  return { ok: true, entries: entries.map((e) => ({ at: formatDateTime(e.at), actor: e.actor, text: e.text })) };
}
