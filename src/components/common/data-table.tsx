import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/*
 * Таблица списка админки. Страница сама решает, что лежит в ячейке (текст, бейдж, кнопки), и
 * передаёт готовые ReactNode: так таблице не нужно знать ни про студентов, ни про факультеты.
 *
 *   <DataTable
 *     columns={[{ key: "name", header: "Название" }, { key: "actions", header: "", className: "w-0" }]}
 *     rows={faculties.map((f) => ({ id: f.id, cells: { name: f.name, actions: <RowActions … /> } }))}
 *     empty={<EmptyState title="Факультетов пока нет" description="…" />}
 *   />
 */

export type DataTableColumn = { key: string; header: string; className?: string };
export type DataTableRow = { id: number | string; cells: Record<string, ReactNode> };

type DataTableProps = {
  columns: DataTableColumn[];
  rows: DataTableRow[];
  /** Что показать вместо таблицы, когда строк нет (обычно EmptyState). */
  empty: ReactNode;
  /** Название таблицы для скринридера («Факультеты»): без него таблица читается как безымянная. */
  label?: string;
};

export function DataTable({ columns, rows, empty, label }: DataTableProps) {
  if (rows.length === 0) return <>{empty}</>;

  return (
    <div className="rounded-xl border bg-card">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.key} className={column.className}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              {columns.map((column) => (
                <TableCell key={column.key} className={column.className}>
                  {row.cells[column.key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
