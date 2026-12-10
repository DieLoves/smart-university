import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listMyCourses } from "@/server/journal/queries";
import { formatGpa } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Курсы и студенты" };

export default function TeacherCoursesPage() {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<CoursesSkeleton />}>
        <CoursesContent />
      </Suspense>
    </div>
  );
}

const COLUMNS = [
  { key: "subject", header: "Дисциплина" },
  { key: "group", header: "Группа" },
  { key: "students", header: "Студентов", className: "text-right tabular-nums" },
  { key: "lessons", header: "Занятий", className: "text-right tabular-nums" },
  { key: "avg", header: "Средний", className: "text-right tabular-nums" },
  { key: "actions", header: "", className: "w-0" },
];

async function CoursesContent() {
  const user = await requireRole("teacher");
  const courses = await listMyCourses(user.id);
  const period = courses[0]?.periodLabel;

  return (
    <>
      <PageHeader
        title="Курсы и студенты"
        description={period ? `Курсы семестра «${period}»: журнал и список студентов группы.` : "Курсы текущего семестра."}
      />
      <DataTable
        label="Мои курсы"
        columns={COLUMNS}
        rows={courses.map((c) => ({
          id: c.courseId,
          cells: {
            subject: <span className="font-medium">{c.subject}</span>,
            group: c.groupName,
            students: c.students,
            lessons: c.lessons,
            avg: c.avg === null ? "—" : formatGpa(c.avg),
            actions: (
              <div className="flex justify-end gap-1">
                <Link
                  href={`/teacher/gradebook?course=${c.courseId}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  aria-label={`Журнал: ${c.subject}, ${c.groupName}`}
                >
                  Журнал
                </Link>
                <Link
                  href={`/teacher/courses/${c.courseId}`}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                  aria-label={`Студенты: ${c.subject}, ${c.groupName}`}
                >
                  Студенты
                </Link>
              </div>
            ),
          },
        }))}
        empty={
          <EmptyState
            title="Курсов пока нет"
            description="Курсы появятся, когда администратор назначит вам дисциплины в группах этого семестра."
            action={
              <Link href="/teacher/schedule" className={buttonVariants({ variant: "outline" })}>
                Моё расписание
              </Link>
            }
          />
        }
      />
    </>
  );
}

function CoursesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка курсов" className="flex flex-col gap-6">
      <PageHeader title="Курсы и студенты" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
