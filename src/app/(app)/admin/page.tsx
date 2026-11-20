import { Suspense } from "react";
import type { Metadata } from "next";
import { GraduationCap, Hourglass, Presentation, UsersRound } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { getAdminSummary } from "@/server/dashboards";
import { formatCount, formatDateTime, plural } from "@/lib/format";
import { roleLabel } from "@/components/shell/nav-config";
import { EmptyState } from "@/components/common/empty-state";
import { StatGridSkeleton } from "@/components/common/page-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { Card } from "@/components/ui/card";
import type { RoleCode } from "@/server/db";

export const metadata: Metadata = { title: "Обзор" };

export default function AdminDashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Обзор" description="Сводка по университету: люди, группы и заявки на доступ." />
      <Suspense fallback={<StatGridSkeleton />}>
        <AdminOverview />
      </Suspense>
    </div>
  );
}

async function AdminOverview() {
  await requireRole("admin");
  const summary = await getAdminSummary();

  return (
    <>
      <section aria-label="Показатели" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Студенты"
          value={formatCount(summary.students)}
          hint="Обучаются сейчас, без архива"
          icon={GraduationCap}
        />
        <StatCard label="Преподаватели" value={formatCount(summary.teachers)} hint="Все карточки преподавателей" icon={Presentation} />
        <StatCard label="Группы" value={formatCount(summary.groups)} hint="На всех факультетах" icon={UsersRound} />
        <StatCard
          label="Ожидают активации"
          value={formatCount(summary.pending)}
          hint={summary.pending > 0 ? "Не могут войти до активации" : "Новых заявок нет"}
          icon={Hourglass}
        />
      </section>

      <section aria-labelledby="pending-heading" className="flex flex-col gap-3">
        <h2 id="pending-heading" className="text-lg font-semibold">
          Новые заявки
        </h2>
        {summary.recentPending.length === 0 ? (
          <EmptyState
            title="Заявок нет"
            description="Когда студент или преподаватель зарегистрируется, его заявка появится здесь."
          />
        ) : (
          <Card className="gap-0 py-0">
            <ul className="divide-y">
              {summary.recentPending.map((user) => (
                <li key={user.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{user.displayName}</p>
                    <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground">
                    <span>{roleLabel[user.role as RoleCode] ?? user.role}</span>
                    <time dateTime={user.createdAt.toISOString()} className="tabular-nums">
                      {formatDateTime(user.createdAt)}
                    </time>
                  </div>
                </li>
              ))}
            </ul>
            {summary.pending > summary.recentPending.length ? (
              <p className="border-t px-5 py-3 text-sm text-muted-foreground">
                И ещё {summary.pending - summary.recentPending.length}{" "}
                {plural(summary.pending - summary.recentPending.length, ["заявка", "заявки", "заявок"])}. Активация — в
                разделе «Пользователи».
              </p>
            ) : null}
          </Card>
        )}
      </section>
    </>
  );
}
