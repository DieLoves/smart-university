import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, CalendarClock, Clock, UsersRound } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { getTeacherDashboard } from "@/server/dashboards";
import { formatCount, formatTime } from "@/lib/format";
import { EmptyState } from "@/components/common/empty-state";
import { StatGridSkeleton } from "@/components/common/page-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Обзор" };

export default function TeacherDashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Обзор" description="Занятия на сегодня и курсы, которые вы ведёте." />
      <Suspense fallback={<StatGridSkeleton />}>
        <TeacherOverview />
      </Suspense>
    </div>
  );
}

async function TeacherOverview() {
  const user = await requireRole("teacher");
  const data = await getTeacherDashboard(user.id);

  if (!data) {
    return (
      <EmptyState
        title="Карточка преподавателя не привязана"
        description="Попросите администратора связать вашу учётную запись с карточкой преподавателя."
      />
    );
  }

  const groups = new Set(data.courses.map((c) => c.group)).size;
  const hours = data.courses.reduce((sum, c) => sum + c.hours, 0);

  return (
    <>
      <section aria-label="Показатели" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Занятия сегодня"
          value={data.today.length}
          hint={data.today.length > 0 ? `Первое в ${formatTime(data.today[0].startsAt)}` : "Свободный день"}
          icon={CalendarClock}
        />
        <StatCard label="Мои курсы" value={data.courses.length} hint="Дисциплины по группам" icon={BookOpen} />
        <StatCard label="Группы" value={groups} hint="Группы, где вы ведёте занятия" icon={UsersRound} />
        <StatCard label="Часы нагрузки" value={formatCount(hours)} hint="Сумма часов по всем курсам" icon={Clock} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="today-heading" className="flex flex-col gap-3">
          <h2 id="today-heading" className="text-lg font-semibold">
            Сегодня
          </h2>
          {data.today.length === 0 ? (
            <EmptyState title="Сегодня занятий нет" description="Расписание на неделю будет в разделе «Моё расписание»." />
          ) : (
            <Card className="gap-0 py-0">
              <ol className="divide-y">
                {data.today.map((lesson) => (
                  <li key={lesson.id} className="flex items-center gap-4 px-5 py-3">
                    <p className="w-28 shrink-0 text-sm font-medium tabular-nums">
                      <time dateTime={lesson.startsAt.toISOString()}>{formatTime(lesson.startsAt)}</time>–
                      <time dateTime={lesson.endsAt.toISOString()}>{formatTime(lesson.endsAt)}</time>
                    </p>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{lesson.subject}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        Группа {lesson.group}, аудитория {lesson.classroom}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </section>

        <section aria-labelledby="courses-heading" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="courses-heading" className="text-lg font-semibold">
              Мои курсы
            </h2>
            {data.courses.length > 0 ? (
              <Link href="/teacher/courses" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Все курсы и студенты
              </Link>
            ) : null}
          </div>
          {data.courses.length === 0 ? (
            <EmptyState title="Курсов пока нет" description="Курсы появятся, когда администратор назначит вам дисциплины." />
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {data.courses.map((course) => (
                  <li key={course.id}>
                    <Link
                      href={`/teacher/gradebook?course=${course.id}`}
                      aria-label={`Журнал: ${course.subject}, группа ${course.group}`}
                      className="flex items-center justify-between gap-4 px-5 py-3 outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{course.subject}</p>
                        <p className="text-sm text-muted-foreground">Группа {course.group}</p>
                      </div>
                      <p className="shrink-0 text-sm text-muted-foreground tabular-nums">{course.hours}&nbsp;ч</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
