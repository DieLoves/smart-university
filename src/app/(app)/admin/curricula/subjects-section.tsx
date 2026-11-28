import type { SubjectRow } from "@/server/catalog/queries";
import { TaskStub } from "@/components/common/task-stub";

/*
 * Задание F09 (docs/tasks/F09-subjects-classrooms.md): этот файл ваш.
 *
 * Страница уже передаёт сюда subjects — дисциплины по алфавиту со счётчиками «в планах» и «курсов»
 * (тип SubjectRow из src/server/catalog/queries.ts). Замените заглушку таблицей дисциплин и кнопками
 * «Добавить», «Изменить», «Удалить». Диалог положите рядом в subject-dialog.tsx. Образец —
 * structure/faculties-section.tsx и structure/faculty-dialog.tsx.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- subjects понадобятся в задании F09; уберите строку
export function SubjectsSection({ subjects }: { subjects: SubjectRow[] }) {
  return <TaskStub id="F09" embedded />;
}
