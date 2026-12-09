/** Что серверное действие вернуло форме (структурно совпадает с FormState из server/forms). */
type ErrorState = { ok?: boolean; message?: string; fieldErrors?: Record<string, string[]> };

/**
 * Текст общей ошибки для окон без видимых полей (ConfirmAction): сообщение действия, а если его нет —
 * первая ошибка любого поля (например, «Не выбран студент» из скрытого id). Для успеха — undefined.
 */
export function formErrorText(state: ErrorState): string | undefined {
  if (state.ok) return undefined;
  if (state.message) return state.message;
  for (const messages of Object.values(state.fieldErrors ?? {})) {
    if (messages[0]) return messages[0];
  }
  return undefined;
}
