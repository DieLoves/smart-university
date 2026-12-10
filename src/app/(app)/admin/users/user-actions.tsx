"use client";

import { Ban, LockOpen } from "lucide-react";
import { setUserStatusAction } from "@/server/users/actions";
import type { Option } from "@/components/common/select-field";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Button } from "@/components/ui/button";
import { ActivateDialog, type ActivateTarget } from "./activate-dialog";

export type UserActionsTarget = ActivateTarget & { status: "pending" | "active" | "blocked" };

/** Действия строки: ждущую запись активируют, активную блокируют, заблокированную разблокируют. */
export function UserActions({
  user,
  teacherCards,
  isSelf,
}: {
  user: UserActionsTarget;
  teacherCards: Option[];
  isSelf: boolean;
}) {
  if (user.status === "pending") return <ActivateDialog user={user} teacherCards={teacherCards} />;

  if (user.status === "blocked") {
    return (
      <ConfirmAction
        trigger={
          <Button variant="outline" size="sm" aria-label={`Разблокировать ${user.email}`}>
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

  // Себя администратор заблокировать не может (БД тоже откажет): кнопки нет.
  if (isSelf) return <span className="text-xs text-muted-foreground">Это вы</span>;

  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Заблокировать ${user.email}`}>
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
