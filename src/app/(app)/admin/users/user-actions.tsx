"use client";

import { Ban, LockOpen, Trash2 } from "lucide-react";
import { deleteUserAction, setUserStatusAction } from "@/server/users/actions";
import type { Option } from "@/components/common/select-field";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Button } from "@/components/ui/button";
import { ActivateDialog, type ActivateTarget } from "./activate-dialog";

export type UserActionsTarget = ActivateTarget & {
  status: "pending" | "active" | "blocked";
};

/**
 * Действия строки: ждущую запись активируют, активную блокируют, заблокированную разблокируют;
 * любую, кроме своей, можно удалить (sp_delete_user, 0020).
 */
export function UserActions({
  user,
  teacherCards,
  isSelf,
}: {
  user: UserActionsTarget;
  teacherCards: Option[];
  isSelf: boolean;
}) {
  // Себя администратор не блокирует и не удаляет (БД тоже откажет): кнопок нет.
  if (isSelf)
    return <span className="text-xs text-muted-foreground">Это вы</span>;

  return (
    <>
      <StatusAction user={user} teacherCards={teacherCards} />
      <DeleteUser user={user} />
    </>
  );
}

function StatusAction({
  user,
  teacherCards,
}: {
  user: UserActionsTarget;
  teacherCards: Option[];
}) {
  if (user.status === "pending")
    return <ActivateDialog user={user} teacherCards={teacherCards} />;

  if (user.status === "blocked") {
    return (
      <ConfirmAction
        trigger={
          <Button
            variant="outline"
            size="sm"
            aria-label={`Разблокировать ${user.email}`}
          >
            <LockOpen aria-hidden data-icon="inline-start" />
            Разблокировать
          </Button>
        }
        title="Разблокировать пользователя?"
        description={`${user.email} снова сможет войти в систему.`}
        confirmLabel="Разблокировать"
        action={setUserStatusAction}
        hidden={{ userId: String(user.id), status: "active" }}
      />
    );
  }

  return (
    <ConfirmAction
      trigger={
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Заблокировать ${user.email}`}
        >
          <Ban aria-hidden data-icon="inline-start" />
          Заблокировать
        </Button>
      }
      title="Заблокировать пользователя?"
      description={`${user.email} будет сразу выведен из системы и не сможет войти, пока вы его не разблокируете.`}
      confirmLabel="Заблокировать"
      action={setUserStatusAction}
      hidden={{ userId: String(user.id), status: "blocked" }}
      destructive
    />
  );
}

function DeleteUser({ user }: { user: UserActionsTarget }) {
  const card =
    user.role === "student"
      ? " Карточка студента с оценками останется — студента целиком удаляют в его карточке."
      : user.role === "teacher"
        ? " Карточка преподавателя останется."
        : "";
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Удалить ${user.email}`}>
          <Trash2 aria-hidden data-icon="inline-start" />
          Удалить
        </Button>
      }
      title="Удалить пользователя?"
      description={`Учётная запись ${user.email} будет удалена без возможности восстановления.${card}`}
      confirmLabel="Удалить"
      action={deleteUserAction}
      hidden={{ userId: String(user.id) }}
      destructive
    />
  );
}
