"use client";

/* Кнопки карточки занятия в сетке администратора: «Изменить» (перенос) и «Удалить». */

import { Trash2 } from "lucide-react";
import { deleteLessonAction } from "@/server/schedule/actions";
import { ConfirmAction } from "@/components/common/confirm-action";
import type { Option } from "@/components/common/select-field";
import { Button } from "@/components/ui/button";
import { EditLessonDialog, type EditableLesson } from "./lesson-dialog";

export function LessonActions({ lesson, rooms }: { lesson: EditableLesson; rooms: Option[] }) {
  return (
    <>
      <EditLessonDialog lesson={lesson} rooms={rooms} />
      <ConfirmAction
        trigger={
          <Button variant="ghost" size="icon-xs" aria-label={`Удалить занятие «${lesson.subject}», ${lesson.groupName}`}>
            <Trash2 aria-hidden />
          </Button>
        }
        title="Удалить занятие?"
        description={
          `Занятие «${lesson.subject}» группы ${lesson.groupName} будет удалено из расписания. ` +
          "Если по нему уже есть отметки посещаемости или оценки, удалить его нельзя — перенесите его."
        }
        confirmLabel="Удалить"
        action={deleteLessonAction}
        hidden={{ id: String(lesson.id) }}
        destructive
      />
    </>
  );
}
