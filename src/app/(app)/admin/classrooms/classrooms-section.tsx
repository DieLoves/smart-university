import type { ClassroomRow } from "@/server/catalog/queries";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { ClassroomDialog, DeleteClassroomButton } from "./classroom-dialog";

/* Блок «Аудитории» — серверный компонент; клиентские только диалоги (classroom-dialog.tsx). */
export function ClassroomsSection({ classrooms }: { classrooms: ClassroomRow[] }) {
  return (
    <section aria-labelledby="classrooms-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="classrooms-heading" className="text-lg font-semibold">
            Аудитории
          </h2>
          <p className="text-sm text-muted-foreground">Удалить можно только аудиторию без занятий в расписании.</p>
        </div>
        <ClassroomDialog />
      </div>

      <DataTable
        label="Аудитории"
        columns={[
          { key: "name", header: "Название" },
          { key: "building", header: "Корпус", className: "hidden sm:table-cell" },
          { key: "capacity", header: "Вместимость", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "lessons", header: "Занятий", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={classrooms.map((c) => {
          const classroom = { id: c.id, name: c.name, building: c.building, capacity: c.capacity };
          const summary = `${c.building} · мест: ${c.capacity} · занятий: ${c.lessonsCount}`;
          return {
            id: c.id,
            cells: {
              name: (
                <div className="min-w-0 py-1.5 whitespace-normal">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground sm:hidden">{summary}</p>
                </div>
              ),
              building: c.building,
              capacity: c.capacity,
              lessons: c.lessonsCount,
              actions: (
                <div className="flex justify-end gap-1">
                  <ClassroomDialog classroom={classroom} />
                  <DeleteClassroomButton classroom={classroom} />
                </div>
              ),
            },
          };
        })}
        empty={
          <EmptyState title="Аудиторий пока нет" description="Добавьте первую аудиторию, затем в неё можно ставить занятия." />
        }
      />
    </section>
  );
}
