import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Clock, Users } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { getTeacher } from "@/server/teachers/queries";
import { spInt } from "@/lib/search-params";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TeacherDialog } from "../teacher-dialog";

export const metadata: Metadata = { title: "Карточка преподавателя" };

type Params = Promise<{ id: string }>;

export default function TeacherPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<TeacherSkeleton />}>
      <TeacherContent params={params} />
    </Suspense>
  );
}

const accountBadge: Record<string, { label: string; variant: "default" | "secondary" | "destructive" }> = {
  active: { label: "Учётная запись активна", variant: "default" },
  pending: { label: "Ожидает подтверждения", variant: "secondary" },
  blocked: { label: "Учётная запись заблокирована", variant: "destructive" },
};

async function TeacherContent({ params }: { params: Params }) {
  await requireRole("admin");
  const { id: rawId } = await params;
  // «/admin/teachers/abc» и «/admin/teachers/0» — такого преподавателя нет.
  const id = spInt({ id: rawId }, "id");
  const teacher = id ? await getTeacher(id) : null;
  if (!teacher) notFound();

  const fullName = [teacher.lastName, teacher.firstName, teacher.middleName].filter(Boolean).join(" ");
  const account = teacher.account ? (accountBadge[teacher.account.status] ?? accountBadge.pending) : null;
  const load = teacher.load.find((l) => l.isCurrent) ?? teacher.load[0];

  return (
    <div className="flex flex-col gap-8">
      <Link href="/admin/teachers" className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Все преподаватели
      </Link>

      <PageHeader
        title={fullName}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span>
              {teacher.position}, {teacher.department}
            </span>
            {account ? (
              <Badge variant={account.variant}>{account.label}</Badge>
            ) : (
              <Badge variant="outline">Нет учётной записи</Badge>
            )}
          </span>
        }
        actions={<TeacherDialog teacher={teacher} />}
      />

      <section aria-labelledby="contacts-heading" className="flex flex-col gap-3">
        <h2 id="contacts-heading" className="text-lg font-semibold">
          Контакты
        </h2>
        <dl className="grid max-w-2xl gap-x-6 gap-y-3 rounded-xl border bg-card p-5 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">E-mail</dt>
          <dd className="break-all">{teacher.email}</dd>
          <dt className="text-muted-foreground">Телефон</dt>
          <dd>{teacher.phone}</dd>
          <dt className="text-muted-foreground">Вход в учётную запись</dt>
          <dd className="break-all">{teacher.account?.email ?? "—"}</dd>
          <dt className="text-muted-foreground">Логин в базе данных</dt>
          <dd className="font-mono text-xs leading-5">{teacher.dbLogin ?? "—"}</dd>
        </dl>
      </section>

      <section aria-labelledby="load-heading" className="flex flex-col gap-3">
        <h2 id="load-heading" className="text-lg font-semibold">
          Нагрузка{load ? `: ${load.periodLabel}` : ""}
        </h2>
        {load ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Курсов" value={load.coursesCount} icon={BookOpen} hint="Дисциплина × группа" />
            <StatCard label="Групп" value={load.groupsCount} icon={Users} hint="Разных групп в семестре" />
            <StatCard label="Часов" value={load.hoursTotal} icon={Clock} hint="Всего за семестр" />
          </div>
        ) : (
          <EmptyState title="Нагрузки пока нет" description="Курсы появятся здесь после назначения." />
        )}
      </section>

      <section aria-labelledby="courses-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="courses-heading" className="text-lg font-semibold">
            Курсы
          </h2>
          <Link href={`/admin/assignments?teacher=${teacher.id}`} className={buttonVariants({ variant: "outline" })}>
            Назначения преподавателя
          </Link>
        </div>
        <DataTable
          label="Курсы преподавателя"
          columns={[
            { key: "subject", header: "Дисциплина" },
            { key: "group", header: "Группа" },
            { key: "period", header: "Семестр", className: "hidden sm:table-cell" },
            { key: "hours", header: "Часов", className: "text-right tabular-nums" },
          ]}
          rows={teacher.courses.map((c) => ({
            id: c.id,
            cells: {
              subject: (
                <div className="py-1.5 whitespace-normal">
                  <p className="font-medium">{c.subject}</p>
                  <p className="text-xs text-muted-foreground sm:hidden">{c.period}</p>
                </div>
              ),
              group: c.group,
              period: c.period,
              hours: c.hours,
            },
          }))}
          empty={<EmptyState title="Курсов нет" description="Этому преподавателю ещё ничего не назначено." />}
        />
      </section>
    </div>
  );
}

function TeacherSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка карточки" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-32 rounded-xl" />
    </div>
  );
}
