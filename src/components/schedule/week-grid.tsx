import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PAIRS } from "@/lib/pairs";
import { weekDays, weekLabel } from "@/lib/week";
import { localDateOf, localTimeOf } from "@/lib/zoned-time";
import type { ScheduleView, WeekLesson } from "@/server/schedule/queries";
import { Badge } from "@/components/ui/badge";

/*
 * Недельная сетка расписания (Server Component). На широком экране — таблица: дни — столбцы, пары —
 * строки (с временем). Суббота появляется, только если в неё есть занятия; занятия не по сетке пар
 * (и в воскресенье) идут списком «Вне сетки пар» под таблицей. На узком экране вместо таблицы —
 * список по дням. Сегодняшний день подсвечен цветом accent.
 *
 * Кнопки действий (у админа «Изменить» / «Удалить») приходят через renderActions: сама сетка не знает
 * о серверных действиях, поэтому страницы преподавателя и студента показывают её только для чтения.
 */

type WeekGridProps = {
  lessons: WeekLesson[];
  /** Понедельник недели, YYYY-MM-DD. */
  week: string;
  /** Чьё это расписание: от этого зависит, что написано в карточке (группа, преподаватель, аудитория). */
  view: ScheduleView;
  renderActions?: (lesson: WeekLesson) => ReactNode;
};

const WEEKDAYS_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const WEEKDAYS_FULL = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const MONTHS_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const MONTHS_FULL = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

/** Номер дня недели (Пн = 0) календарной даты YYYY-MM-DD. */
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const dayOfMonth = (date: string) => Number(date.slice(8, 10));
const monthIndex = (date: string) => Number(date.slice(5, 7)) - 1;

/** «Пн, 7 дек» */
const shortDayLabel = (date: string) =>
  `${WEEKDAYS_SHORT[weekdayOf(date)]}, ${dayOfMonth(date)} ${MONTHS_SHORT[monthIndex(date)]}`;
/** «Понедельник, 7 декабря» */
const fullDayLabel = (date: string) =>
  `${WEEKDAYS_FULL[weekdayOf(date)]}, ${dayOfMonth(date)} ${MONTHS_FULL[monthIndex(date)]}`;

const pairLabel = (pair: number) => `${pair + 1} пара`;
const timeLabel = (lesson: WeekLesson) => `${localTimeOf(lesson.startsAt)}–${localTimeOf(lesson.endsAt)}`;

/** Что показать под названием дисциплины: то, чего не видно из выбранного расписания. */
function detailsOf(lesson: WeekLesson, view: ScheduleView): string {
  if (view === "group") return `${lesson.teacherName} · ${lesson.classroomName}`;
  if (view === "teacher") return `${lesson.groupName} · ${lesson.classroomName}`;
  return `${lesson.groupName} · ${lesson.teacherName}`;
}

export function WeekGrid({ lessons, week, view, renderActions }: WeekGridProps) {
  const today = localDateOf(new Date());
  const days = weekDays(week); // Пн–Сб
  const hasSaturday = lessons.some((l) => l.day === days[5]);
  const gridDays = hasSaturday ? days : days.slice(0, 5);

  const inGrid = (l: WeekLesson) => l.pair !== null && gridDays.includes(l.day);
  const offGrid = lessons.filter((l) => !inGrid(l));
  // Дни узкого списка: будни всегда, суббота и воскресенье — только с занятиями.
  const listDays = [...new Set([...gridDays, ...lessons.map((l) => l.day)])].sort();

  const card = (lesson: WeekLesson) => (
    <LessonCard key={lesson.lessonId} lesson={lesson} view={view} actions={renderActions?.(lesson)} />
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Широкий экран: таблица пар × дней. */}
      <div className="hidden overflow-x-auto rounded-2xl border bg-card lg:block">
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">Расписание на неделю {weekLabel(week)}</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="w-28 px-3 py-2.5 text-left font-medium text-muted-foreground">
                Пара
              </th>
              {gridDays.map((day) => (
                <th
                  key={day}
                  scope="col"
                  aria-current={day === today ? "date" : undefined}
                  className={cn("px-2 py-2.5 text-left font-medium", day === today && "bg-accent")}
                >
                  {shortDayLabel(day)}
                  {day === today ? <span className="ml-1.5 font-normal text-primary">сегодня</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PAIRS.map(([from, to], pair) => (
              <tr key={pair} className="border-b last:border-b-0">
                <th scope="row" className="px-3 py-2 text-left align-top font-normal">
                  <span className="block font-medium">{pairLabel(pair)}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {from}–{to}
                  </span>
                </th>
                {gridDays.map((day) => (
                  <td key={day} className={cn("p-1.5 align-top", day === today && "bg-accent")}>
                    <div className="flex flex-col gap-1.5">
                      {lessons.filter((l) => l.day === day && l.pair === pair).map(card)}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {offGrid.length > 0 ? (
        <section aria-labelledby="week-off-grid" className="hidden flex-col gap-2 lg:flex">
          <h2 id="week-off-grid" className="font-medium">
            Вне сетки пар
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {offGrid.map((lesson) => (
              <li key={lesson.lessonId} className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{shortDayLabel(lesson.day)}</span>
                {card(lesson)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Узкий экран: список по дням. */}
      <div className="flex flex-col gap-4 lg:hidden">
        {listDays.map((day) => {
          const dayLessons = lessons.filter((l) => l.day === day);
          return (
            <section
              key={day}
              aria-labelledby={`week-day-${day}`}
              aria-current={day === today ? "date" : undefined}
              className={cn("flex flex-col gap-2 rounded-2xl border bg-card p-3", day === today && "bg-accent")}
            >
              <h2 id={`week-day-${day}`} className="flex items-center gap-2 font-medium">
                {fullDayLabel(day)}
                {day === today ? <Badge variant="secondary">сегодня</Badge> : null}
              </h2>
              {dayLessons.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {dayLessons.map((lesson) => (
                    <li key={lesson.lessonId}>
                      <LessonCard lesson={lesson} view={view} actions={renderActions?.(lesson)} withPair />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Занятий нет</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function LessonCard({
  lesson,
  view,
  actions,
  withPair = false,
}: {
  lesson: WeekLesson;
  view: ScheduleView;
  actions?: ReactNode;
  /** В списке по дням строк-пар нет, поэтому номер пары пишется в карточке. */
  withPair?: boolean;
}) {
  return (
    <div data-slot="lesson-card" className="flex flex-col gap-0.5 rounded-lg border bg-card p-2 shadow-xs">
      <p className="leading-snug font-medium">{lesson.subject}</p>
      <p className="text-xs text-muted-foreground">{detailsOf(lesson, view)}</p>
      {lesson.topic ? <p className="line-clamp-2 text-xs text-muted-foreground">Тема: {lesson.topic}</p> : null}
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {withPair && lesson.pair !== null ? `${pairLabel(lesson.pair)} · ` : null}
          {timeLabel(lesson)}
        </p>
        {actions ? <div className="ml-auto flex gap-1">{actions}</div> : null}
      </div>
    </div>
  );
}
