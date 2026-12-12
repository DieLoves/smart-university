"use client";

/*
 * Кнопки действий карточки. Набор считается из isArchived, а не хранится в состоянии: после
 * действия сервер присылает новую карточку, и кнопки меняются сами. У архивного студента —
 * только «Восстановить». Перевод и статус — диалоги с формой, архив и восстановление —
 * подтверждения со скрытым id. «Удалить» — навсегда, со всей историей (sp_delete_student, 0020).
 */

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import {
  archiveStudentAction,
  deleteStudentAction,
  restoreStudentAction,
} from "@/server/students/actions";
import type { StudentStatus } from "@/server/students/constants";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Button } from "@/components/ui/button";
import { StatusDialog } from "./status-dialog";
import { TransferDialog } from "./transfer-dialog";

export function StudentActions({
  studentId,
  fullName,
  groupId,
  groupName,
  status,
  isArchived,
  groups,
}: {
  studentId: number;
  fullName: string;
  groupId: number;
  groupName: string;
  status: StudentStatus;
  isArchived: boolean;
  groups: { id: number; name: string }[];
}) {
  const hidden = { id: String(studentId) };
  const remove = (
    <ConfirmAction
      trigger={
        <Button variant="ghost">
          <Trash2 aria-hidden data-icon="inline-start" />
          Удалить
        </Button>
      }
      title="Удалить студента навсегда?"
      description={`${fullName} будет удалён вместе с оценками, посещаемостью, попытками тестов и учётной записью. Отменить это нельзя; чтобы только скрыть студента, отправьте его в архив.`}
      confirmLabel="Удалить навсегда"
      action={deleteStudentAction}
      hidden={hidden}
      destructive
    />
  );

  if (isArchived) {
    return (
      <>
        <ConfirmAction
          trigger={
            <Button>
              <ArchiveRestore aria-hidden data-icon="inline-start" />
              Восстановить
            </Button>
          }
          title="Восстановить студента?"
          description={`${fullName} снова появится в списках студентов и групп.`}
          confirmLabel="Восстановить"
          action={restoreStudentAction}
          hidden={hidden}
        />
        {remove}
      </>
    );
  }

  return (
    <>
      <TransferDialog
        studentId={studentId}
        fullName={fullName}
        currentGroup={groupName}
        groups={groups.filter((g) => g.id !== groupId)}
      />
      <StatusDialog studentId={studentId} fullName={fullName} status={status} />
      <ConfirmAction
        trigger={
          <Button variant="outline">
            <Archive aria-hidden data-icon="inline-start" />В архив
          </Button>
        }
        title="Отправить в архив?"
        description={`${fullName} исчезнет из списков студентов и групп. Историю и оценки это не удаляет: студента можно восстановить.`}
        confirmLabel="В архив"
        action={archiveStudentAction}
        hidden={hidden}
      />
      {remove}
    </>
  );
}
