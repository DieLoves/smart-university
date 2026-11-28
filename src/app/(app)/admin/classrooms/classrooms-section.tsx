import type { ClassroomRow } from "@/server/catalog/queries";
import { TaskStub } from "@/components/common/task-stub";

/*
 * Задание F09 (docs/tasks/F09-subjects-classrooms.md): этот файл ваш.
 *
 * Страница уже передаёт сюда classrooms — аудитории по названию с числом занятий в расписании
 * (тип ClassroomRow из src/server/catalog/queries.ts). Замените заглушку таблицей аудиторий и
 * кнопками «Добавить», «Изменить», «Удалить». Диалог положите рядом в classroom-dialog.tsx.
 * Образец — structure/faculties-section.tsx и structure/faculty-dialog.tsx.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- classrooms понадобятся в задании F09; уберите строку
export function ClassroomsSection({ classrooms }: { classrooms: ClassroomRow[] }) {
  return <TaskStub id="F09" embedded />;
}
