import type { FacultyNode } from "@/server/structure/queries";
import { plural } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { DeleteFacultyButton, FacultyDialog } from "./faculty-dialog";

/*
 * Блок «Факультеты» — серверный компонент: данные пришли из getStructure() на странице, здесь их
 * только раскладывают по таблице. Интерактивные кусочки (диалоги, подтверждение удаления) —
 * клиентские компоненты из faculty-dialog.tsx; им передаём обычные данные (id, название, код),
 * а не функции и не объекты Prisma.
 */
export function FacultiesSection({ faculties }: { faculties: FacultyNode[] }) {
  return (
    <section aria-labelledby="faculties-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="faculties-heading" className="text-lg font-semibold">
            Факультеты
          </h2>
          <p className="text-sm text-muted-foreground">Удалить можно только факультет без специальностей.</p>
        </div>
        <FacultyDialog />
      </div>

      <DataTable
        label="Факультеты"
        columns={[
          { key: "name", header: "Название" },
          // На телефоне эти колонки прячем: код и счётчики дублируются строкой под названием.
          { key: "code", header: "Код", className: "hidden sm:table-cell" },
          { key: "specialties", header: "Специальности", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "groups", header: "Группы", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={faculties.map((f) => {
          const specialties = f.specialties.length;
          const groups = f.specialties.reduce((sum, s) => sum + s.groups.length, 0);
          const faculty = { id: f.id, name: f.name, code: f.code };
          const summary = [
            f.code,
            `${specialties} ${plural(specialties, ["специальность", "специальности", "специальностей"])}`,
            `${groups} ${plural(groups, ["группа", "группы", "групп"])}`,
          ].join(" · ");
          return {
            id: f.id,
            cells: {
              name: (
                <div className="min-w-0 py-1.5 whitespace-normal">
                  <p className="font-medium">{f.name}</p>
                  <p className="text-xs text-muted-foreground sm:hidden">{summary}</p>
                </div>
              ),
              code: <span className="font-mono text-xs">{f.code}</span>,
              specialties,
              groups,
              actions: (
                <div className="flex justify-end gap-1">
                  <FacultyDialog faculty={faculty} />
                  <DeleteFacultyButton faculty={faculty} />
                </div>
              ),
            },
          };
        })}
        empty={
          <EmptyState
            title="Факультетов пока нет"
            description="Добавьте первый факультет, затем в нём появятся специальности и группы."
          />
        }
      />
    </section>
  );
}
