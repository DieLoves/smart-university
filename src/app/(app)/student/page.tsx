import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CircleAlert, Star, UsersRound } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { getStudentDashboard, type DebtReason, type StudentLesson } from "@/server/dashboards";
import { formatGpa, formatTime, plural } from "@/lib/format";
import { EmptyState } from "@/components/common/empty-state";
import { StatGridSkeleton } from "@/components/common/page-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatWindow } from "@/lib/exam-format";

export const metadata: Metadata = { title: "Кабинет" };

const DEBT_REASON: Record<DebtReason, string> = {
  low_grade: "Средний балл ниже 3",
  low_attendance: "Посещаемость ниже 50\u00a0%",
  exam_failed: "Экзамен не сдан",
};

export default function StudentDashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Кабинет" description="Ваша успеваемость и академические долги." />
      <Suspense fallback={<StatGridSkeleton />}>
        <StudentOverview />
      </Suspense>
    </div>
  );
}

async function StudentOverview() {
  const user = await requireRole("student");
  const data = await getStudentDashboard(user.id);

  if (!data) {
    return (
      <EmptyState
        title="Карточка студента не привязана"
        description="Попросите администратора связать вашу учётную запись с карточкой студента."
      />
    );
  }

  // A debt is a course (one entry per course), even when it is in debt for several reasons.
  const debtCount = data.debts.length;

  const lessonsOf = (day: "today" | "tomorrow") => data.lessons.filter((l) => l.day === day);
  const today = lessonsOf("today");
  const tomorrow = lessonsOf("tomorrow");

  return (
    <>
      <section aria-label="Показатели" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Средний балл"
          value={data.gpa === null ? "—" : formatGpa(data.gpa)}
          hint={data.gpa === null ? "Оценок пока нет" : "По всем оценкам"}
          icon={Star}
        />
        <StatCard
          label="Академические долги"
          value={debtCount}
          hint={debtCount === 0 ? "Все дисциплины в порядке" : "Закройте до начала сессии"}
          icon={CircleAlert}
        />
        <StatCard
          label="Посещаемость"
          value={data.attendance === null ? "—" : `${Math.round(data.attendance)}\u00a0%`}
          hint="Без уважительных пропусков"
          icon={CalendarCheck}
        />
        <StatCard label="Группа" value={data.group} icon={UsersRound} />
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="today-heading" className="flex flex-col gap-3">
          <h2 id="today-heading" className="text-lg font-semibold">
            Сегодня
          </h2>
          {today.length === 0 ? (
            <EmptyState title="Сегодня занятий нет" description="Расписание на ближайшие дни — в разделе «Расписание»." />
          ) : (
            <LessonList lessons={today} />
          )}
          {tomorrow.length > 0 ? (
            <>
              <h3 className="mt-2 text-sm font-medium text-muted-foreground">Завтра</h3>
              <LessonList lessons={tomorrow} />
            </>
          ) : null}
        </section>

        <section aria-labelledby="exams-heading" className="flex flex-col gap-3">
          <h2 id="exams-heading" className="text-lg font-semibold">
            Ближайшие тесты
          </h2>
          {data.exams.length === 0 ? (
            <EmptyState title="Тестов пока нет" description="Когда преподаватель откроет тест, он появится здесь." />
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {data.exams.map((exam) => (
                  <li key={exam.examId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
                    <div>
                      <p className="font-medium">{exam.title}</p>
                      <p className="text-sm text-muted-foreground">
                        {exam.subject} · {formatWindow(exam.opensAt, exam.closesAt)}
                      </p>
                    </div>
                    <Link
                      href={`/student/courses/${exam.courseId}`}
                      className={buttonVariants({ variant: exam.canStart ? "default" : "outline", size: "sm" })}
                      aria-label={`Перейти к тесту «${exam.title}»`}
                    >
                      Перейти
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>

      <section aria-labelledby="debts-heading" className="flex flex-col gap-3">
        <h2 id="debts-heading" className="text-lg font-semibold">
          Долги
        </h2>
        {debtCount === 0 ? (
          <EmptyState
            title="Долгов нет"
            description={"По всем дисциплинам средний балл не ниже 3, посещаемость не ниже 50\u00a0%, экзамены сданы."}
          />
        ) : (
          <Card className="gap-0 py-0">
            <p className="border-b px-5 py-3 text-sm text-muted-foreground">
              {debtCount} {plural(debtCount, ["долг", "долга", "долгов"])}: каждый закрывается у преподавателя дисциплины.
            </p>
            <ul className="divide-y">
              {data.debts.map((debt) => (
                <li key={debt.courseId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
                  <p className="font-medium">{debt.subject}</p>
                  <ul aria-label="Причины" className="flex flex-wrap gap-1.5">
                    {debt.reasons.map((reason) => (
                      <li key={reason} className="rounded-sm bg-grade-2-bg px-2 py-0.5 text-sm font-medium text-grade-2">
                        {DEBT_REASON[reason]}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </>
  );
}

function LessonList({ lessons }: { lessons: StudentLesson[] }) {
  return (
    <Card className="gap-0 py-0">
      <ul className="divide-y">
        {lessons.map((lesson) => (
          <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
            <div>
              <p className="font-medium">{lesson.subject}</p>
              <p className="text-sm text-muted-foreground">{lesson.teacher}</p>
            </div>
            <p className="text-sm tabular-nums">
              {formatTime(lesson.startsAt)}–{formatTime(lesson.endsAt)} · {lesson.classroom}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
