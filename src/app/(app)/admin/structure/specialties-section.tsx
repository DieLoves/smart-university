import type { FacultyNode } from "@/server/structure/queries";
import { TaskStub } from "@/components/common/task-stub";

/*
 * Задание F04 (docs/tasks/F04-specialties-groups.md): этот файл ваш.
 *
 * Страница уже передаёт сюда всё дерево: faculties — факультеты → специальности → группы
 * с числом студентов (тип FacultyNode из src/server/structure/queries.ts). Замените заглушку
 * списком специальностей по факультетам с их группами и кнопками «Добавить», «Изменить», «Удалить».
 * Образец — faculties-section.tsx и faculty-dialog.tsx рядом.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- faculties понадобятся в задании F04; уберите строку
export function SpecialtiesSection({ faculties }: { faculties: FacultyNode[] }) {
  return <TaskStub id="F04" embedded />;
}
