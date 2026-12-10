import { ATTEMPT_STATUS_LABELS } from "@/server/exams/constants";
import type { ExamResults } from "@/server/exams/queries";
import { formatCount } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { percent } from "@/lib/exam-format";

const COLUMNS = [
  { key: "name", header: "Студент" },
  { key: "card", header: "Зачётка", className: "tabular-nums" },
  { key: "attempts", header: "Попыток", className: "text-right tabular-nums" },
  { key: "best", header: "Лучший, %", className: "text-right tabular-nums" },
  { key: "passed", header: "Итог" },
  { key: "last", header: "Последняя попытка" },
];

/** Сводка по тесту и таблица студентов курса: кто пытался, лучший результат, сдал ли. */
export function ResultsTab({ results }: { results: ExamResults }) {
  const { summary, rows, exam } = results;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Студентов с попытками" value={formatCount(summary.studentsCount)} />
        <StatCard label="Завершённых попыток" value={formatCount(summary.attemptsCount)} />
        <StatCard label="Средний результат" value={summary.avgScore === null ? "—" : `${percent(summary.avgScore)} %`} />
        <StatCard
          label="Доля сдавших"
          value={summary.passRate === null ? "—" : `${percent(summary.passRate)} %`}
          hint={`Проходной: ${exam.passPercent} %`}
        />
      </div>
      <DataTable
        label={`Результаты: ${exam.title}`}
        columns={COLUMNS}
        rows={rows.map((r) => ({
          id: r.studentId,
          cells: {
            name: <span className="font-medium">{r.fullName}</span>,
            card: r.cardNo,
            attempts: r.attempts,
            best: r.bestScore === null ? "—" : percent(r.bestScore),
            passed:
              r.passed === null ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <Badge variant={r.passed ? "default" : "destructive"}>{r.passed ? "Сдал" : "Не сдал"}</Badge>
              ),
            last: r.lastStatus === null ? <span className="text-muted-foreground">Не приступал</span> : ATTEMPT_STATUS_LABELS[r.lastStatus],
          },
        }))}
        empty={<EmptyState title="Студентов нет" description="В группе курса нет студентов, и попыток по тесту тоже нет." />}
      />
    </div>
  );
}
