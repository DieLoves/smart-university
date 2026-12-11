import { Fragment } from "react";
import Link from "next/link";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import type { MyAttempt, StudentExam } from "@/server/exams/student";
import type { CourseExams } from "@/server/student-courses";
import { formatDateTime, formatTime } from "@/lib/format";
import { formatWindow, percent } from "@/lib/exam-format";
import { AttemptStatusBadge, PassedBadge } from "@/components/exams/attempt-badges";
import { StartButton } from "@/components/exams/start-button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/*
 * Вкладка «Тестирование» курса: тесты в трёх группах, как раньше на странице «Экзамены», а под каждым
 * тестом — раскрывающийся список своих попыток (ТЗ §4.6: просмотр истории попыток и результатов).
 */

type Column = { key: "title" | "window" | "duration" | "attempts" | "best" | "passed" | "action"; header: string; className?: string };

const COL = {
  title: { key: "title", header: "Тест" },
  window: { key: "window", header: "Окно" },
  duration: { key: "duration", header: "Время", className: "text-right tabular-nums" },
  attempts: { key: "attempts", header: "Попытки", className: "text-right tabular-nums" },
  best: { key: "best", header: "Лучший, %", className: "text-right tabular-nums" },
  passed: { key: "passed", header: "Итог" },
  action: { key: "action", header: "", className: "w-0" },
} satisfies Record<string, Column>;

const SECTIONS: { key: "available" | "upcoming" | "done"; title: string; columns: Column[]; empty: string }[] = [
  {
    key: "available",
    title: "Доступны сейчас",
    columns: [COL.title, COL.window, COL.duration, COL.attempts, COL.best, COL.action],
    empty: "Сейчас нет открытых тестов, которые можно пройти.",
  },
  {
    key: "upcoming",
    title: "Скоро откроются",
    columns: [COL.title, COL.window, COL.duration, COL.attempts],
    empty: "Запланированных тестов нет.",
  },
  {
    key: "done",
    title: "Завершённые",
    columns: [COL.title, COL.window, COL.attempts, COL.best, COL.passed],
    empty: "Здесь появятся тесты, у которых закрылось окно или закончились попытки.",
  },
];

export async function TestsTab({ exams: examsPromise }: { exams: Promise<CourseExams | null> }) {
  const exams = await examsPromise;
  if (!exams) return null; // чужой курс: страница уже показала «не найдено»

  return (
    <div className="flex flex-col gap-8">
      {SECTIONS.map((section) => (
        <section key={section.key} aria-labelledby={`tests-${section.key}`} className="flex flex-col gap-3">
          <h2 id={`tests-${section.key}`} className="text-lg font-semibold">
            {section.title}
          </h2>
          {exams[section.key].length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">{section.empty}</p>
          ) : (
            <div className="rounded-xl border bg-card">
              <Table aria-label={section.title}>
                <TableHeader>
                  <TableRow>
                    {section.columns.map((c) => (
                      <TableHead key={c.key} className={c.className}>
                        {c.header}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {exams[section.key].map((exam) => (
                    <ExamRows key={exam.examId} exam={exam} columns={section.columns} attempts={exams.attempts.get(exam.examId) ?? []} />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function ExamRows({ exam, columns, attempts }: { exam: StudentExam; columns: Column[]; attempts: MyAttempt[] }) {
  const cells: Record<Column["key"], React.ReactNode> = {
    title: (
      <span className="flex flex-col">
        <span className="font-medium">{exam.title}</span>
        <span className="text-sm text-muted-foreground">{EXAM_KIND_LABELS[exam.kind]}</span>
      </span>
    ),
    window: <span className="text-sm text-muted-foreground">{formatWindow(exam.opensAt, exam.closesAt)}</span>,
    duration: `${exam.durationMin} мин`,
    attempts: `${exam.attemptsUsed} из ${exam.maxAttempts ?? "∞"}`,
    best: exam.bestScore === null ? "—" : percent(exam.bestScore),
    passed: <PassedBadge passed={exam.passed} />,
    action: <StartButton examId={exam.examId} title={exam.title} resume={exam.inProgressResultId !== null} />,
  };
  return (
    <Fragment>
      <TableRow className={attempts.length > 0 ? "border-b-0" : undefined}>
        {columns.map((c) => (
          <TableCell key={c.key} className={c.className}>
            {cells[c.key]}
          </TableCell>
        ))}
      </TableRow>
      {attempts.length > 0 ? (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={columns.length} className="pt-0">
            <AttemptList title={exam.title} attempts={attempts} />
          </TableCell>
        </TableRow>
      ) : null}
    </Fragment>
  );
}

function AttemptList({ title, attempts }: { title: string; attempts: MyAttempt[] }) {
  return (
    <details className="group rounded-lg bg-muted/40 px-3 py-2">
      <summary className="cursor-pointer text-sm text-muted-foreground select-none">Мои попытки ({attempts.length})</summary>
      <ul aria-label={`Попытки: ${title}`} className="mt-2 divide-y">
        {attempts.map((a) => (
          <li key={a.resultId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
            <span className="w-8 tabular-nums text-muted-foreground">№{a.attemptNo}</span>
            <span className="min-w-56 tabular-nums">
              {formatDateTime(a.startedAt)}
              {a.finishedAt ? `–${formatTime(a.finishedAt)}` : ""}
            </span>
            <span className="w-28">
              <AttemptStatusBadge status={a.status} />
            </span>
            <span className="w-14 text-right tabular-nums">{a.scorePercent === null ? "—" : `${percent(a.scorePercent)} %`}</span>
            <PassedBadge passed={a.passed} />
            <Link
              href={`/student/exams/attempt/${a.resultId}`}
              className="ml-auto text-sm font-medium underline-offset-4 hover:underline"
              aria-label={`Посмотреть попытку ${a.attemptNo}: ${title}`}
            >
              {a.status === "in_progress" ? "Продолжить" : "Посмотреть"}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
