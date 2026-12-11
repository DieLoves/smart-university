import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import type { MyAttempt } from "@/server/exams/student";
import { listMyCourses, type MyCourseCard } from "@/server/student-courses";
import { formatDateTime, formatDayMonth, formatGpa, plural } from "@/lib/format";
import { percent } from "@/lib/exam-format";
import { spInt, type SP } from "@/lib/search-params";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { AttemptStatusBadge, PassedBadge } from "@/components/exams/attempt-badges";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { DebtBadge, GradePill } from "@/components/journal/marks";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Мои курсы" };

export default function StudentCoursesPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Мои курсы" description="Дисциплины семестра: тесты, оценки и посещаемость по каждой." />
      <Suspense fallback={<CoursesSkeleton />}>
        <CoursesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CoursesContent({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole("student");
  const my = await listMyCourses(user.id, spInt(await searchParams, "period"));

  if (!my) {
    return (
      <EmptyState
        title="Карточка студента не привязана"
        description="Учётная запись не связана с действующей карточкой студента. Обратитесь к администратору."
      />
    );
  }
  if (my.periodId === null) {
    return (
      <>
        <EmptyState title="Курсов пока нет" description="Когда вас запишут на дисциплины, они появятся здесь." />
        <PastAttempts attempts={my.pastAttempts} />
      </>
    );
  }

  return (
    <>
      <FilterBar
        filters={[
          {
            key: "period",
            label: "Семестр",
            options: my.periods.map((p) => ({ value: String(p.id), label: p.label })),
            defaultValue: String(my.periodId),
          },
        ]}
      />
      {my.courses.length === 0 ? (
        <EmptyState title="В этом семестре курсов нет" description="Выберите другой семестр." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {my.courses.map((course) => (
            <li key={course.courseId}>
              <CourseCard course={course} />
            </li>
          ))}
        </ul>
      )}
      <PastAttempts attempts={my.pastAttempts} />
    </>
  );
}

const PAST_COLUMNS = [
  { key: "exam", header: "Тест" },
  { key: "subject", header: "Дисциплина", className: "hidden md:table-cell" },
  { key: "no", header: "№", className: "text-right tabular-nums" },
  { key: "started", header: "Начало", className: "tabular-nums" },
  { key: "status", header: "Статус" },
  { key: "score", header: "Результат, %", className: "text-right tabular-nums" },
  { key: "passed", header: "Итог" },
];

/** История попыток по курсам без активной записи (после перевода): у таких курсов нет своей страницы. */
function PastAttempts({ attempts }: { attempts: MyAttempt[] }) {
  if (attempts.length === 0) return null;
  return (
    <section aria-labelledby="past-attempts" className="flex flex-col gap-3">
      <div>
        <h2 id="past-attempts" className="text-lg font-semibold">
          Попытки по прежним курсам
        </h2>
        <p className="text-sm text-muted-foreground">Курсы, на которые вы больше не записаны: например, после перевода в другую группу.</p>
      </div>
      <DataTable
        label="Попытки по прежним курсам"
        columns={PAST_COLUMNS}
        rows={attempts.map((a) => ({
          id: a.resultId,
          cells: {
            exam: (
              <Link href={`/student/exams/attempt/${a.resultId}`} className="font-medium underline-offset-4 hover:underline">
                {a.title}
              </Link>
            ),
            subject: a.subject,
            no: a.attemptNo,
            started: formatDateTime(a.startedAt),
            status: <AttemptStatusBadge status={a.status} />,
            score: a.scorePercent === null ? "—" : percent(a.scorePercent),
            passed: <PassedBadge passed={a.passed} />,
          },
        }))}
        empty={null}
      />
    </section>
  );
}

function CourseCard({ course }: { course: MyCourseCard }) {
  return (
    <Link
      href={`/student/courses/${course.courseId}`}
      aria-label={course.subject}
      className="group block h-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="h-full gap-3 px-5 py-5 transition-colors group-hover:border-primary/60">
        <div>
          <h2 className="text-lg font-semibold">{course.subject}</h2>
          <p className="text-sm text-muted-foreground">{course.teacher}</p>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>
            <span className="text-muted-foreground">Средний </span>
            <span className="font-medium tabular-nums">{course.avg === null ? "—" : formatGpa(course.avg)}</span>
          </span>
          {course.final !== null ? (
            <span className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Итоговая</span>
              <GradePill value={course.final} className="h-6 min-w-6" />
            </span>
          ) : (
            <span>
              <span className="text-muted-foreground">Посещаемость </span>
              <span className="font-medium tabular-nums">
                {course.attendancePercent === null ? "—" : `${Math.round(course.attendancePercent)} %`}
              </span>
            </span>
          )}
        </p>
        <CourseTags course={course} />
      </Card>
    </Link>
  );
}

function CourseTags({ course }: { course: MyCourseCard }) {
  const tags: React.ReactNode[] = [];
  if (course.debts.length > 0) tags.push(<DebtBadge key="debt" />);
  if (course.openTests > 0) {
    tags.push(
      <Tag key="open">
        {course.openTests} {plural(course.openTests, ["тест открыт", "теста открыто", "тестов открыто"])}
      </Tag>,
    );
  }
  if (course.nextExamAt) tags.push(<Tag key="exam">Экзамен {formatDayMonth(course.nextExamAt)}</Tag>);
  return (
    <div className="mt-auto flex flex-wrap gap-1.5">
      {tags.length > 0 ? tags : <span className="text-sm text-muted-foreground">Тестов сейчас нет</span>}
    </div>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">{children}</span>;
}

function CoursesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка курсов" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-36 rounded-xl" />
      </div>
    </div>
  );
}
