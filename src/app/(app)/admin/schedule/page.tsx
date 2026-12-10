import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import {
  getWeek,
  getWeekConflicts,
  listCoursesForLesson,
  listScheduleTargets,
  type ScheduleView,
  type WeekConflict,
  type WeekLesson,
} from "@/server/schedule/queries";
import { formatDateTime } from "@/lib/format";
import { spInt, spString, type SP } from "@/lib/search-params";
import { addDays, parseWeek, shiftWeek } from "@/lib/week";
import { localDateOf } from "@/lib/zoned-time";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { WeekGrid } from "@/components/schedule/week-grid";
import { WeekNav } from "@/components/schedule/week-nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AddLessonDialog } from "./lesson-dialog";
import { LessonActions } from "./lesson-actions";
import { ScheduleSwitcher } from "./schedule-switcher";

export const metadata: Metadata = { title: "Расписание" };

const BASE_PATH = "/admin/schedule";

export default function SchedulePage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Расписание"
        description="Неделя группы, преподавателя или аудитории. Пересечения занятий не пропускает база данных."
      />
      {/* searchParams — промис: его читают внутри Suspense, заголовок показывается сразу. */}
      <Suspense fallback={<ScheduleSkeleton />}>
        <ScheduleContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const parseView = (value: string | undefined): ScheduleView =>
  value === "teacher" || value === "room" ? value : "group";

/** Что делать, если объектов выбранного вида ещё нет. */
const NO_TARGETS: Record<ScheduleView, { title: string; description: string; href: string; link: string }> = {
  group: { title: "Групп пока нет", description: "Расписание строится по группам.", href: "/admin/structure", link: "Добавить группу" },
  teacher: { title: "Преподавателей пока нет", description: "Добавьте преподавателя и назначьте ему дисциплины.", href: "/admin/teachers", link: "К преподавателям" },
  room: { title: "Аудиторий пока нет", description: "Занятия проходят в аудиториях.", href: "/admin/classrooms", link: "Добавить аудиторию" },
};

async function ScheduleContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const view = parseView(spString(sp, "view"));
  const week = parseWeek(spString(sp, "week"));

  const targets = await listScheduleTargets();
  const list = { group: targets.groups, teacher: targets.teachers, room: targets.rooms }[view];
  const options = list.map((t) => ({ value: String(t.id), label: t.label }));
  // id не из списка (устаревшая ссылка, мусор) — как его отсутствие: первый объект.
  const idParam = spInt(sp, "id");
  const id = idParam !== undefined && list.some((t) => t.id === idParam) ? idParam : list[0]?.id;

  if (id === undefined) {
    const empty = NO_TARGETS[view];
    return (
      <ScheduleSwitcher view={view} targets={options}>
        <EmptyState
          title={empty.title}
          description={empty.description}
          action={
            <Link href={empty.href} className={buttonVariants({ variant: "outline" })}>
              {empty.link}
            </Link>
          }
        />
      </ScheduleSwitcher>
    );
  }

  const [lessons, conflicts, { periodLabel, courses }] = await Promise.all([
    getWeek({ view, id, week }),
    getWeekConflicts(week),
    listCoursesForLesson(),
  ]);

  const rooms = targets.rooms.map((r) => ({ value: String(r.id), label: r.label }));
  const today = localDateOf(new Date());
  // Параметры адреса, которые переносятся при смене недели; вид «Группа» и id по умолчанию не пишутся.
  const navParams: Record<string, string> = {};
  if (view !== "group") navParams.view = view;
  if (id === idParam) navParams.id = String(id);

  return (
    <ScheduleSwitcher view={view} targets={options}>
      <div className="flex flex-col gap-4">
        {conflicts.length > 0 ? <ConflictsBanner conflicts={conflicts} lessons={lessons} /> : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <WeekNav week={week} basePath={BASE_PATH} params={navParams} />
          {courses.length > 0 ? (
            <AddLessonDialog
              courses={courses.map((c) => ({ value: String(c.id), label: c.label }))}
              periodLabel={periodLabel}
              rooms={rooms}
              defaultDate={today >= week && today < addDays(week, 7) ? today : week}
            />
          ) : null}
        </div>

        {lessons.length > 0 ? (
          <WeekGrid
            lessons={lessons}
            week={week}
            view={view}
            renderActions={(l) => (
              <LessonActions
                lesson={{
                  id: l.lessonId,
                  subject: l.subject,
                  groupName: l.groupName,
                  day: l.day,
                  pair: l.pair,
                  classroomId: l.classroomId,
                  topic: l.topic,
                }}
                rooms={rooms}
              />
            )}
          />
        ) : (
          <EmptyState
            title="На этой неделе занятий нет"
            description="Добавьте занятие или откройте другую неделю."
            action={
              <Link
                href={`${BASE_PATH}?${new URLSearchParams({ ...navParams, week: shiftWeek(week, 1) })}`}
                className={buttonVariants({ variant: "outline" })}
              >
                Следующая неделя
              </Link>
            }
          />
        )}
      </div>
    </ScheduleSwitcher>
  );
}

const CONFLICT_KINDS: Record<WeekConflict["kind"], string> = {
  teacher: "у преподавателя два занятия одновременно",
  room: "в аудитории два занятия одновременно",
  group: "у группы два занятия одновременно",
};

/*
 * В норме пересечений нет: их не пускает триггер БД. Баннер — на случай данных, внесённых в обход
 * приложения. Занятия из показанного расписания описываются по-человечески, остальные — номером.
 */
function ConflictsBanner({ conflicts, lessons }: { conflicts: WeekConflict[]; lessons: WeekLesson[] }) {
  const byId = new Map(lessons.map((l) => [l.lessonId, l]));
  const describe = (id: number) => {
    const l = byId.get(id);
    return l ? `«${l.subject}», ${l.groupName}, ${formatDateTime(l.startsAt)}` : `занятие № ${id}`;
  };
  return (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertTitle>Найдены пересечения</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          {conflicts.map((c) => (
            <li key={`${c.lessonId}-${c.otherLessonId}-${c.kind}`}>
              {describe(c.lessonId)} и {describe(c.otherLessonId)}: {CONFLICT_KINDS[c.kind]}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function ScheduleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка расписания" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-80" />
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
