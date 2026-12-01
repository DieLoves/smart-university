import "server-only";
import { withActor, type Actor } from "@/server/db";
import type { StudentInput } from "./schemas";

// Запись — в withActor: триггер admin-only (0010) видит, кто пишет.

/**
 * Без id — создаёт (статус «учится» по умолчанию), с id — изменяет анкету.
 * При изменении groupId и archivedAt НЕ отправляем: триггер trg_student_protected_fields разрешает
 * их менять только процедурам sp_transfer_student / sp_archive_student / sp_restore_student.
 */
export async function saveStudent(actor: Actor, { id, groupId, middleName, ...rest }: StudentInput): Promise<void> {
  const data = { ...rest, middleName: middleName ?? null };
  await withActor(actor, async (tx) => {
    if (id) {
      await tx.student.update({ where: { id }, data });
    } else {
      if (!groupId) throw new Error("groupId is required to create a student");
      await tx.student.create({ data: { ...data, groupId } });
    }
  });
}
