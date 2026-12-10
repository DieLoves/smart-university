import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listMyCourses } from "@/server/journal/queries";
import { listMyExams, type MyExam } from "@/server/exams/queries";
import { EXAM_KIND_LABELS } from "@/server/exams/constants";
import { byRu } from "@/lib/sort";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { formatWindow, percent } from "@/lib/exam-format";
import { ExamStatusBadge } from "@/components/exams/exam-status-badge";
import { CreateExamDialog } from "./exam-dialog";

export const metadata: Metadata = { title: "Тесты и экзамены" };

export default function TeacherExamsPage() {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<ExamsSkeleton />}>
        <ExamsContent />
      </Suspense>
    </div>
  );
}

const COLUMNS = [
  { key: "title", header: "Название" },
  { key: "kind", header: "Вид" },
  { key: "status", header: "Статус" },
  { key: "window", header: "Окно" },
  { key: "questions", header: "Вопросов", className: "text-right tabular-nums" },
  { key: "attempts", header: "Попыток", className: "text-right tabular-nums" },
  { key: "avg", header: "Средний, %", className: "text-right tabular-nums" },
];

async function ExamsContent() {
  const user = await requireRole("teacher");
  const [courses, exams] = await Promise.all([listMyCourses(user.id), listMyExams(user.id)]);
  const options = courses.map((c) => ({ value: String(c.courseId), label: `${c.subject} · ${c.groupName}` }));

  // Курсы с тестами (в том числе прошлых семестров) и курсы текущего семестра без тестов — по названию.
  const byCourse = new Map<number, { label: string; exams: MyExam[] }>();
  for (const e of exams) {
    const group = byCourse.get(e.courseId) ?? { label: `${e.subject} · ${e.groupName}`, exams: [] };
    group.exams.push(e);
    byCourse.set(e.courseId, group);
  }
  const groups = [...byCourse.entries()].sort(([, a], [, b]) => byRu(a.label, b.label));

  return (
    <>
      <PageHeader
        title="Тесты и экзамены"
        description="Тесты по вашим курсам: черновики видны только вам, опубликованные — студентам группы."
        actions={options.length > 0 ? <CreateExamDialog courses={options} /> : null}
      />
      {groups.length === 0 ? (
        <EmptyState
          title="Тестов пока нет"
          description={
            options.length > 0
              ? "Нажмите «Создать тест», добавьте вопросы в конструкторе и опубликуйте."
              : "Тест создаётся в курсе: он появится, когда администратор назначит вам дисциплины в группах."
          }
        />
      ) : (
        groups.map(([courseId, group]) => (
          <section key={courseId} aria-labelledby={`course-${courseId}`} className="flex flex-col gap-3">
            <h2 id={`course-${courseId}`} className="text-lg font-semibold">
              {group.label}
            </h2>
            <DataTable
              label={`Тесты: ${group.label}`}
              columns={COLUMNS}
              rows={group.exams.map((e) => ({
                id: e.examId,
                cells: {
                  title: (
                    <Link href={`/teacher/exams/${e.examId}`} className="font-medium underline-offset-4 hover:underline">
                      {e.title}
                    </Link>
                  ),
                  kind: EXAM_KIND_LABELS[e.kind],
                  status: <ExamStatusBadge status={e.status} />,
                  window: <span className="text-sm text-muted-foreground">{formatWindow(e.opensAt, e.closesAt)}</span>,
                  questions: e.questions,
                  attempts: e.attempts,
                  avg: e.avgScore === null ? "—" : percent(e.avgScore),
                },
              }))}
              empty={null}
            />
          </section>
        ))
      )}
    </>
  );
}

function ExamsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка тестов" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
