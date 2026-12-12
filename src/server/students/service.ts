import "server-only";
import { withActor, type Actor } from "@/server/db";
import { FieldRuleError } from "@/server/forms";
import type { StudentInput } from "./schemas";
import type { StudentStatus } from "./constants";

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

// Архив, восстановление и перевод — только процедурами: они сами меняют записи на курсы. Правила
// («только администратор», «студент в архиве», «уже в этой группе») проверяет БД и отвечает
// SU_FORBIDDEN / SU_SAME_GROUP с русским текстом; writeErrorState показывает его как есть.

export async function archiveStudent(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.$executeRaw`CALL sp_archive_student(${id})`);
}

export async function restoreStudent(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.$executeRaw`CALL sp_restore_student(${id})`);
}

export async function transferStudent(actor: Actor, id: number, groupId: number): Promise<void> {
  await withActor(actor, (tx) => tx.$executeRaw`CALL sp_transfer_student(${id}, ${groupId})`);
}

/** Тот же класс ошибки, что у правил БД: writeErrorState покажет текст в форме. */
export const ARCHIVED_STATUS_MESSAGE = "Сначала восстановите студента";

export const STATUS_UNCHANGED_MESSAGE = "Статус не изменился";

/**
 * Статус меняется обычным UPDATE: триггеры сами пишут student_status_history и переводят записи на
 * курсы. Архивному студенту статус не меняем — это правило сервиса (в БД его нет).
 */
export async function setStudentStatus(actor: Actor, id: number, status: StudentStatus): Promise<void> {
  await withActor(actor, async (tx) => {
    const s = await tx.student.findUniqueOrThrow({ where: { id }, select: { archivedAt: true, status: true } });
    if (s.archivedAt) throw new Error(`SU_FORBIDDEN: ${ARCHIVED_STATUS_MESSAGE}`);
    // Тот же статус — это не изменение: ничего не пишем, ошибка показывается под полем.
    if (s.status === status) throw new FieldRuleError("status", STATUS_UNCHANGED_MESSAGE);
    await tx.student.update({ where: { id }, data: { status } });
  });
}

/**
 * Удаление навсегда (0020): карточка, записи на курсы, посещаемость, оценки с историей, попытки тестов
 * и учётная запись студента — одной процедурой sp_delete_student. Только администратор (решает БД).
 */
export async function deleteStudent(actor: Actor, id: number): Promise<void> {
  await withActor(actor, (tx) => tx.$executeRaw`CALL sp_delete_student(${id})`);
}
