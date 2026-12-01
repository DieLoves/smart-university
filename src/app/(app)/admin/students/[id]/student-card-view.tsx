import type { StudentCard } from "@/server/students/queries";
import { TaskStub } from "@/components/common/task-stub";

/*
 * Задание F02 (docs/tasks/F02-student-card.md): этот файл ваш.
 *
 * Страница уже передаёт сюда card — всё о студенте (тип StudentCard из src/server/students/queries.ts:
 * анкета, средний балл, успеваемость по курсам, долги, история) — и groups: группы для выбора при
 * переводе. Замените заглушку шапкой (ФИО, группа, статус, «В архиве») и вкладками «Данные» /
 * «Успеваемость» / «История», а действия «Перевести в группу», «Изменить статус», «В архив» и
 * «Восстановить» положите рядом: student-actions.tsx, transfer-dialog.tsx, status-dialog.tsx.
 * Образец диалога — structure/faculty-dialog.tsx, для «Изменить» годится ../student-dialog.tsx.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- card и groups понадобятся в задании F02; уберите строку
export function StudentCardView({ card, groups }: { card: StudentCard; groups: { id: number; name: string; facultyId: number }[] }) {
  return <TaskStub id="F02" embedded />;
}
