import Link from "next/link";
import type { RoleCode } from "@/server/db";
import { requireRole } from "@/server/auth/session";
import { getMyWeek } from "@/server/schedule/my-week";
import { parseWeek, shiftWeek } from "@/lib/week";
import { spString, type SP } from "@/lib/search-params";
import { EmptyState } from "@/components/common/empty-state";
import { WeekGrid } from "@/components/schedule/week-grid";
import { WeekNav } from "@/components/schedule/week-nav";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const NO_SCHEDULE = {
  teacher: {
    no_card: {
      title: "Карточка преподавателя не привязана",
      description: "Попросите администратора связать вашу учётную запись с карточкой преподавателя.",
    },
  },
  student: {
    no_card: {
      title: "Карточка студента не привязана",
      description: "Попросите администратора связать вашу учётную запись с карточкой студента.",
    },
    archived: {
      title: "Расписания нет",
      description: "Ваша карточка студента в архиве, поэтому расписание группы не показывается.",
    },
  },
} as const;

/** Неделя расписания текущего преподавателя или студента: только чтение, неделя берётся из ?week. */
export async function MySchedule({
  role,
  basePath,
  searchParams,
}: {
  role: Extract<RoleCode, "teacher" | "student">;
  basePath: string;
  searchParams: Promise<SP>;
}) {
  const user = await requireRole(role);
  const week = parseWeek(spString(await searchParams, "week"));
  const my = await getMyWeek(user, week);

  if (my.lessons === null) {
    const texts: Partial<Record<"no_card" | "archived", { title: string; description: string }>> = NO_SCHEDULE[role];
    return <EmptyState {...(texts[my.reason] ?? NO_SCHEDULE.student.no_card)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <WeekNav week={week} basePath={basePath} />
      {my.lessons.length > 0 ? (
        <WeekGrid lessons={my.lessons} week={week} view={role === "teacher" ? "teacher" : "group"} />
      ) : (
        <EmptyState
          title="На этой неделе занятий нет"
          description="Откройте другую неделю."
          action={
            <Link href={`${basePath}?week=${shiftWeek(week, 1)}`} className={buttonVariants({ variant: "outline" })}>
              Следующая неделя
            </Link>
          }
        />
      )}
    </div>
  );
}

export function MyScheduleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка расписания" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
