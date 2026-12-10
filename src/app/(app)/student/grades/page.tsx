import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { getMyGrades, type CourseGrades, type GradeKind } from "@/server/student-grades";
import { formatGpa, formatShortDate } from "@/lib/format";
import { spInt, type SP } from "@/lib/search-params";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { AttendanceMark, DebtBadge, GradePill } from "@/components/journal/marks";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Оценки и посещаемость" };

const KIND_LABEL: Record<GradeKind, string> = { current: "Текущая", control: "Контрольная", final: "Итоговая" };

export default function StudentGradesPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Оценки и посещаемость" description="Оценки, пропуски и долги по дисциплинам семестра." />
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
      {my.courses.length === 0 ? (
        <EmptyState title="В этом семестре курсов нет" description="Выберите другой семестр." />
      ) : (
        <div className="flex flex-col gap-4">
          {my.courses.map((course) => (
            <CourseCard key={course.courseId} course={course} />
          ))}
        </div>
      )}
    </>
  );
}

function CourseCard({ course }: { course: CourseGrades }) {
  const { absences } = course;
  return (
    <Card className="gap-4 px-5 py-5" role="group" aria-label={course.subject}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {course.subject}
            {course.debts.length > 0 ? <DebtBadge /> : null}
          </h2>
          <p className="text-sm text-muted-foreground">{course.teacher}</p>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <Fact label="Средний" value={course.avg === null ? "—" : formatGpa(course.avg)} />
          <Fact
            label="Посещаемость"
            value={course.attendancePercent === null ? "—" : `${Math.round(course.attendancePercent)} %`}
          />
          <Fact label="Итоговая" value={course.final === null ? "—" : <GradePill value={course.final} />} />
        </dl>
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        Пропуски:
        <span>
          <AttendanceMark status="absent" /> {absences.absent}
        </span>
        <span>
          <AttendanceMark status="late" /> {absences.late}
        </span>
        <span>
          <AttendanceMark status="excused" /> {absences.excused}
        </span>
      </p>

      {course.grades.length === 0 ? (
        <p className="text-sm text-muted-foreground">Оценок по этой дисциплине пока нет.</p>
      ) : (
        <ul aria-label={`Оценки: ${course.subject}`} className="divide-y rounded-lg border">
          {course.grades.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
              <span className="w-12 tabular-nums text-muted-foreground">{formatShortDate(g.date)}</span>
              <span className="w-28">{KIND_LABEL[g.kind]}</span>
              <GradePill value={g.value} />
              {g.comment ? <span className="text-muted-foreground">{g.comment}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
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
