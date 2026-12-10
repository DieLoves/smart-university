"use client";

/*
 * Кнопки действий карточки. Набор считается из isArchived, а не хранится в состоянии: после
 * действия сервер присылает новую карточку, и кнопки меняются сами. У архивного студента —
 * только «Восстановить». Перевод и статус — диалоги с формой, архив и восстановление —
 * подтверждения со скрытым id.
 */

import { Archive, ArchiveRestore } from "lucide-react";
import { archiveStudentAction, restoreStudentAction } from "@/server/students/actions";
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

  if (isArchived) {
    return (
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
    </>
  );
}
