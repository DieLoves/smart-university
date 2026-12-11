import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { getMyGrades, type CourseGrades, type GradeKind } from "@/server/student-grades";
import { formatGpa, formatShortDate } from "@/lib/format";
import { spInt, type SP } from "@/lib/search-params";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { AttendanceMark, DebtBadge, GradePill } from "@/components/journal/marks";
import { DataTable } from "@/components/common/data-table";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Оценки и посещаемость" };

const KIND_LABEL: Record<GradeKind, string> = { current: "Текущая", control: "Контрольная", final: "Итоговая" };

export default function StudentGradesPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Оценки и посещаемость" description="Сводка по дисциплинам семестра. Подробности — по клику на дисциплину." />
      <Suspense fallback={<GradesSkeleton />}>
        <GradesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function GradesContent({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole("student");
  const my = await getMyGrades(user.id, spInt(await searchParams, "period"));

  if (!my) {
    return (
      <EmptyState
        title="Карточка студента не привязана"
        description="Учётная запись не связана с действующей карточкой студента. Обратитесь к администратору."
      />
    );
  }
  if (my.periodId === null) {
    return <EmptyState title="Курсов пока нет" description="Когда вас запишут на дисциплины, оценки появятся здесь." />;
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
      <DataTable
        label="Оценки и посещаемость"
        columns={COLUMNS}
        rows={my.courses.map((course) => ({ id: course.courseId, cells: courseCells(course) }))}
        empty={<EmptyState title="В этом семестре курсов нет" description="Выберите другой семестр." />}
      />
    </>
  );
}

/** Сколько последних оценок видно в строке; остальные — «+N», подробности на странице курса. */
const RECENT = 5;

const COLUMNS = [
  { key: "subject", header: "Дисциплина" },
  { key: "grades", header: "Оценки" },
  { key: "avg", header: "Средний", className: "text-right tabular-nums" },
  { key: "attendance", header: "Посещ.", className: "text-right tabular-nums" },
  { key: "absences", header: "Пропуски", className: "hidden md:table-cell" },
  { key: "final", header: "Итоговая", className: "text-center" },
];

function courseCells(course: CourseGrades) {
  // grades — новые сверху; в строке последние RECENT слева направо по времени.
  const recent = course.grades.slice(0, RECENT).reverse();
  const older = course.grades.length - recent.length;
  return {
    subject: (
      <span className="flex flex-col">
        <span className="flex items-center gap-2">
          <Link
            href={`/student/courses/${course.courseId}?tab=grades`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {course.subject}
          </Link>
          {course.debts.length > 0 ? <DebtBadge /> : null}
        </span>
        <span className="text-sm text-muted-foreground">{course.teacher}</span>
      </span>
    ),
    grades:
      recent.length === 0 ? (
        <span className="text-sm text-muted-foreground">Оценок пока нет</span>
      ) : (
        <span className="flex items-center gap-1.5">
          {older > 0 ? <span className="text-sm text-muted-foreground tabular-nums">+{older}</span> : null}
          <ul aria-label={`Последние оценки: ${course.subject}`} className="flex gap-1">
            {recent.map((g) => (
              <li key={g.id} title={`${formatShortDate(g.date)} · ${KIND_LABEL[g.kind]}`}>
                <GradePill value={g.value} />
              </li>
            ))}
          </ul>
        </span>
      ),
    avg: course.avg === null ? "—" : formatGpa(course.avg),
    attendance: course.attendancePercent === null ? "—" : `${Math.round(course.attendancePercent)}\u00a0%`,
    absences: (
      <span className="flex gap-3 text-sm tabular-nums">
        <span>
          <AttendanceMark status="absent" /> {course.absences.absent}
        </span>
        <span>
          <AttendanceMark status="late" /> {course.absences.late}
        </span>
        <span>
          <AttendanceMark status="excused" /> {course.absences.excused}
        </span>
      </span>
    ),
    final: course.final === null ? <span className="text-muted-foreground">—</span> : <GradePill value={course.final} />,
  };
}

function GradesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
