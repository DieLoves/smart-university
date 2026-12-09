import type { SubjectRow } from "@/server/catalog/queries";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { DeleteSubjectButton, SubjectDialog } from "./subject-dialog";

/*
 * Блок «Дисциплины» — серверный компонент: массив пришёл со страницы, здесь он раскладывается по
 * таблице. Клиентские только диалоги; им передаём простые данные, а не строку SubjectRow целиком.
 */
export function SubjectsSection({ subjects }: { subjects: SubjectRow[] }) {
  return (
    <section aria-labelledby="subjects-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="subjects-heading" className="text-lg font-semibold">
            Дисциплины
          </h2>
          <p className="text-sm text-muted-foreground">
            Удалить можно только дисциплину, которой нет в учебных планах и курсах.
          </p>
        </div>
        <SubjectDialog />
      </div>

      <DataTable
        label="Дисциплины"
        columns={[
          { key: "name", header: "Название" },
          { key: "code", header: "Код", className: "hidden sm:table-cell" },
          { key: "credits", header: "Зачётные единицы", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "hours", header: "Часы", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "plans", header: "В планах", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "courses", header: "Курсов", className: "hidden text-right tabular-nums sm:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={subjects.map((s) => {
          const subject = { id: s.id, name: s.name, code: s.code, credits: s.credits, hours: s.hours };
          const summary = `${s.code} · ${s.credits} з.е. · ${s.hours} ч · в планах: ${s.usedInCurricula} · курсов: ${s.coursesCount}`;
          return {
            id: s.id,
            cells: {
              name: (
                <div className="min-w-0 py-1.5 whitespace-normal">
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground sm:hidden">{summary}</p>
                </div>
              ),
              code: <span className="font-mono text-xs">{s.code}</span>,
              credits: s.credits,
              hours: s.hours,
              plans: s.usedInCurricula,
              courses: s.coursesCount,
              actions: (
                <div className="flex justify-end gap-1">
                  <SubjectDialog subject={subject} />
                  <DeleteSubjectButton subject={subject} />
                </div>
              ),
            },
          };
        })}
        empty={
          <EmptyState
            title="Дисциплин пока нет"
            description="Добавьте первую дисциплину, затем её можно включить в учебный план."
          />
        }
      />
    </section>
  );
}
