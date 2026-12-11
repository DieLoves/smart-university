import type { GradeKind } from "@/server/student-grades";
import type { JournalRow } from "@/server/student-courses";
import { formatShortDate } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { AttendanceMark, GradePill } from "@/components/journal/marks";

/* Вкладка «Оценки и посещаемость» курса: одна строка — занятие (отметка и оценки) или оценка без занятия. */

const KIND_LABEL: Record<GradeKind, string> = { current: "Текущая", control: "Контрольная", final: "Итоговая" };

const COLUMNS = [
  { key: "date", header: "Дата", className: "w-20 tabular-nums" },
  { key: "attendance", header: "Посещение", className: "w-28" },
  { key: "grades", header: "Оценки" },
  { key: "comment", header: "Комментарий", className: "text-muted-foreground" },
];

export async function GradesTab({ journal: journalPromise }: { journal: Promise<JournalRow[] | null> }) {
  const journal = await journalPromise;
  if (!journal) return null; // чужой курс: страница уже показала «не найдено»

  return (
    <DataTable
      label="Оценки и посещаемость"
      columns={COLUMNS}
      rows={journal.map((row) => ({
        id: row.key,
        cells: {
          date: formatShortDate(row.date),
          attendance:
            row.attendance === null ? (
              <span className="text-muted-foreground">—</span>
            ) : row.attendance === "present" ? (
              <span className="text-sm text-muted-foreground">был</span>
            ) : (
              <AttendanceMark status={row.attendance} />
            ),
          grades:
            row.grades.length === 0 ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {row.grades.map((g) => (
                  <span key={g.id} className="flex items-center gap-1.5 text-sm">
                    <GradePill value={g.value} />
                    {KIND_LABEL[g.kind]}
                  </span>
                ))}
              </span>
            ),
          comment: row.grades
            .map((g) => g.comment)
            .filter(Boolean)
            .join("; "),
        },
      }))}
      empty={<EmptyState title="Отметок и оценок пока нет" description="Они появятся, когда преподаватель заполнит журнал." />}
    />
  );
}
