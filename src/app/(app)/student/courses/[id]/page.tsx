import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth/session";
import { getCourseExams, getCourseJournal, getStudentCourse, type StudentCourse } from "@/server/student-courses";
import { formatGpa } from "@/lib/format";
import { spInt, spString, type SP } from "@/lib/search-params";
import { PageHeader } from "@/components/common/page-header";
import { UrlTabs, type UrlTab } from "@/components/common/url-tabs";
import { DebtBadge, GradePill } from "@/components/journal/marks";
import { Skeleton } from "@/components/ui/skeleton";
import { GradesTab } from "./grades-tab";
import { TestsTab } from "./tests-tab";

export const metadata: Metadata = { title: "Курс" };

type Params = Promise<{ id: string }>;

/** Вкладки курса. Первая — по умолчанию (без ?tab). Сюда же потом добавится «Задания». */
const TABS: UrlTab[] = [
  { value: "tests", label: "Тестирование" },
  { value: "grades", label: "Оценки и посещаемость" },
];

export default function StudentCoursePage({ params, searchParams }: { params: Params; searchParams: Promise<SP> }) {
  return (
    <Suspense fallback={<CourseSkeleton />}>
      <CourseContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CourseContent({ params, searchParams }: { params: Params; searchParams: Promise<SP> }) {
  const user = await requireRole("student");
  const [{ id: rawId }, sp] = await Promise.all([params, searchParams]);
  const id = spInt({ id: rawId }, "id");
  if (!id) notFound();

  const tab = spString(sp, "tab") === "grades" ? "grades" : "tests";
  // Данные вкладки запрашиваются вместе с шапкой, а не после неё; чужой курс вернёт null и там.
  const journal = tab === "grades" ? getCourseJournal(user.id, id) : null;
  const exams = tab === "tests" ? getCourseExams(user.id, id) : null;
  const course = await getStudentCourse(user.id, id);
  if (!course) notFound();

  return (
    <div className="flex flex-col gap-6">
      <Link href="/student/courses" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Мои курсы
      </Link>
      <PageHeader title={course.subject} description={`${course.teacher} · ${course.group} · ${course.period}`} />
      <CourseFacts course={course} />
      <UrlTabs value={tab} tabs={TABS}>
        <Suspense fallback={<Skeleton className="h-48 rounded-xl" />}>
          {journal ? <GradesTab journal={journal} /> : exams ? <TestsTab exams={exams} /> : null}
        </Suspense>
      </UrlTabs>
    </div>
  );
}

function CourseFacts({ course }: { course: StudentCourse }) {
  return (
    <dl className="flex flex-wrap items-end gap-x-10 gap-y-3" aria-label="Показатели курса">
      <Fact label="Средний" value={course.avg === null ? "—" : formatGpa(course.avg)} />
      <Fact
        label="Посещаемость"
        value={course.attendancePercent === null ? "—" : `${Math.round(course.attendancePercent)} %`}
      />
      <Fact label="Итоговая" value={course.final === null ? "—" : <GradePill value={course.final} />} />
      {course.debts.length > 0 ? (
        <div className="pb-1">
          <DebtBadge />
        </div>
      ) : null}
    </dl>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-display text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function CourseSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка курса" className="flex flex-col gap-6">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-12 w-96" />
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-48 rounded-xl" />
    </div>
  );
}
