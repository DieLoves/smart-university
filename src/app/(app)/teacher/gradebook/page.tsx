import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { getGradebook, listMyCourses, type Gradebook } from "@/server/journal/queries";
import { formatDayMonth, formatGpa, formatShortDate, formatTime } from "@/lib/format";
import { spInt, type SP } from "@/lib/search-params";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar, type FilterOption } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { GradebookGrid, type GridLesson, type GridStudent } from "./gradebook-grid";

export const metadata: Metadata = { title: "Журнал" };

const BASE_PATH = "/teacher/gradebook";

export default function GradebookPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Журнал"
        description="Оценки и посещаемость по занятиям. Нажмите на ячейку, чтобы отметить студента, на дату — чтобы задать тему."
      />
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<GradebookSkeleton />}>
        <GradebookContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/*
 * ?course=<id> — курс преподавателя; без параметра — первый курс текущего семестра, и выбор этого первого
 * курса убирает параметр из адреса. Курс прошлого семестра (ссылка с дашборда) тоже открывается: он
 * добавляется в список выбора. Чужой или несуществующий курс — «Курс не найден».
 */
async function GradebookContent({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole("teacher");
  const sp = await searchParams;
  const courses = await listMyCourses(user.id);
  const courseParam = spInt(sp, "course");
  const courseId = courseParam ?? courses[0]?.courseId;

  if (courseId === undefined) {
    return (
      <EmptyState
        title="Курсов пока нет"
        description="Журнал появится, когда администратор назначит вам дисциплины в группах этого семестра."
        action={
          <Link href="/teacher/schedule" className={buttonVariants({ variant: "outline" })}>
            Моё расписание
          </Link>
        }
      />
    );
  }

  const book = await getGradebook(user.id, courseId);
  const options: FilterOption[] = courses.map((c) => ({ value: String(c.courseId), label: `${c.subject} · ${c.groupName}` }));
  if (book && !options.some((o) => o.value === String(courseId))) {
    options.push({ value: String(courseId), label: `${book.course.subject} · ${book.course.groupName} · ${book.course.periodLabel}` });
  }
  const selector =
    options.length > 0 ? <FilterBar filters={[{ key: "course", label: "Курс", options, defaultValue: options[0].value }]} /> : null;

  if (!book) {
    return (
      <div className="flex flex-col gap-4">
        {selector}
        <EmptyState
          title="Курс не найден"
          description="Такого курса нет среди ваших: возможно, его передали другому преподавателю или в адресе опечатка."
          action={
            <Link href={BASE_PATH} className={buttonVariants({ variant: "outline" })}>
              Открыть первый курс
            </Link>
          }
        />
      </div>
    );
  }

  const { course } = book;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        {selector}
        <p className="text-sm text-muted-foreground">
          Группа {course.groupName}, {course.periodLabel} ·{" "}
          <Link href={`/teacher/courses/${course.courseId}`} className="underline-offset-4 hover:text-foreground hover:underline">
            студенты курса
          </Link>
        </p>
      </div>
      <GradebookBody book={book} />
    </div>
  );
}

function GradebookBody({ book }: { book: Gradebook }) {
  if (book.students.length === 0) {
    return (
      <EmptyState
        title="В группе нет студентов"
        description="Строки журнала появятся, когда администратор зачислит студентов в группу."
        action={
          <Link href="/teacher/courses" className={buttonVariants({ variant: "outline" })}>
            К моим курсам
          </Link>
        }
      />
    );
  }
  if (book.lessons.length === 0) {
    return (
      <EmptyState
        title="Занятий ещё не было"
        description="Колонки журнала появятся в день первого занятия курса."
        action={
          <Link href="/teacher/schedule" className={buttonVariants({ variant: "outline" })}>
            Моё расписание
          </Link>
        }
      />
    );
  }

  // Даты считаются здесь: APP_TIMEZONE есть только на сервере. Два занятия в один день различаются временем.
  const days = book.lessons.map((l) => formatShortDate(l.startsAt));
  const lessons: GridLesson[] = book.lessons.map((l, i) => {
    const header = days[i];
    const time = formatTime(l.startsAt);
    const shared = days.indexOf(header) !== days.lastIndexOf(header);
    return {
      lessonId: l.lessonId,
      header: shared ? `${header} ${time}` : header,
      label: shared ? `${formatDayMonth(l.startsAt)}, ${time}` : formatDayMonth(l.startsAt),
      dateTime: l.startsAt.toISOString(),
      topic: l.topic,
    };
  });
  const students: GridStudent[] = book.students.map((s) => ({
    studentId: s.studentId,
    fullName: s.fullName,
    shortName: shortName(s.fullName),
    avg: s.avg === null ? "—" : formatGpa(s.avg),
    attendance: s.attendancePercent === null ? "—" : `${Math.round(s.attendancePercent)} %`,
    final: s.final,
    debt: s.debt,
  }));

  return (
    <GradebookGrid
      courseId={book.course.courseId}
      subject={book.course.subject}
      groupName={book.course.groupName}
      lessons={lessons}
      students={students}
      cells={book.cells}
    />
  );
}

/** «Иванов Иван Иванович» → «Иванов И. И.». */
function shortName(fullName: string): string {
  const [last, ...rest] = fullName.split(" ");
  return [last, ...rest.map((part) => `${part[0]}.`)].join(" ");
}

function GradebookSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка журнала" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
