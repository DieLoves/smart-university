import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/server/auth/session";
import { listTeacherCardsWithoutAccount, listUsers, type UserRow } from "@/server/users/queries";
import { PAGE_SIZE, clampPage, spPage, spString, type SP } from "@/lib/search-params";
import { formatShortDate } from "@/lib/format";
import { resolveFilterValue } from "@/lib/filter-value";
import { roleLabel } from "@/components/shell/nav-config";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { UserActions } from "./user-actions";

export const metadata: Metadata = { title: "Пользователи" };

const STATUS_OPTIONS = [
  { value: "pending", label: "Ждут активации" },
  { value: "active", label: "Активные" },
  { value: "blocked", label: "Заблокированные" },
];
const ROLE_OPTIONS = [
  { value: "student", label: roleLabel.student },
  { value: "teacher", label: roleLabel.teacher },
  { value: "admin", label: roleLabel.admin },
];

const STATUS_BADGE: Record<UserRow["status"], { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  pending: { label: "Ждёт активации", variant: "outline" },
  active: { label: "Активна", variant: "secondary" },
  blocked: { label: "Заблокирована", variant: "destructive" },
};

export default function UsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Пользователи"
        description="Учётные записи: активация с привязкой к карточке студента или преподавателя и блокировка."
      />
      <Suspense fallback={<UsersSkeleton />}>
        <UsersContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function UsersContent({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireRole("admin");
  const sp = await searchParams;
  const q = spString(sp, "q");
  const status = resolveFilterValue(spString(sp, "status") ?? null, STATUS_OPTIONS) || undefined;
  const role = resolveFilterValue(spString(sp, "role") ?? null, ROLE_OPTIONS) || undefined;

  let page = spPage(sp);
  let result = await listUsers({ q, role, status, page });
  const clamped = clampPage(page, result.total, PAGE_SIZE);
  if (clamped !== page) {
    page = clamped;
    result = await listUsers({ q, role, status, page });
  }
  const { rows, total } = result;
  const filtered = Boolean(q || role || status);

  // Список карточек нужен только диалогу активации преподавателя.
  const teacherCards = rows.some((u) => u.status === "pending" && u.role === "teacher")
    ? (await listTeacherCardsWithoutAccount()).map((t) => ({ value: String(t.id), label: t.label }))
    : [];

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        search={{ placeholder: "Поиск по e-mail или имени" }}
        filters={[
          { key: "status", label: "Статус", options: STATUS_OPTIONS },
          { key: "role", label: "Роль", options: ROLE_OPTIONS },
        ]}
      />
      <DataTable
        label="Пользователи"
        columns={[
          { key: "user", header: "Пользователь" },
          { key: "role", header: "Роль", className: "hidden sm:table-cell" },
          { key: "status", header: "Статус" },
          { key: "card", header: "Карточка", className: "hidden lg:table-cell" },
          { key: "created", header: "Регистрация", className: "hidden md:table-cell" },
          { key: "actions", header: "Действия", className: "w-0 text-right" },
        ]}
        rows={rows.map((u) => ({
          id: u.id,
          cells: {
            user: (
              <div className="min-w-0 py-1.5 whitespace-normal">
                <p className="font-medium">{u.displayName}</p>
                <p className="text-xs break-all text-muted-foreground">{u.email}</p>
              </div>
            ),
            role: roleLabel[u.role],
            status: <Badge variant={STATUS_BADGE[u.status].variant}>{STATUS_BADGE[u.status].label}</Badge>,
            card: (
              <span className="whitespace-normal">
                {u.card ??
                  (u.pendingCardNo ? (
                    <span className="text-muted-foreground">Указан при регистрации: {u.pendingCardNo}</span>
                  ) : (
                    <span className="text-muted-foreground">Не привязана</span>
                  ))}
              </span>
            ),
            created: <span className="tabular-nums">{formatShortDate(u.createdAt)}</span>,
            actions: (
              <div className="flex justify-end gap-1">
                <UserActions user={u} teacherCards={teacherCards} isSelf={u.id === me.id} />
              </div>
            ),
          },
        }))}
        empty={
          filtered ? (
            <EmptyState title="Никого не нашли" description="Измените запрос или снимите фильтры." />
          ) : (
            <EmptyState title="Пользователей пока нет" description="Учётные записи появляются при регистрации." />
          )
        }
      />
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} />
    </div>
  );
}

function UsersSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка пользователей" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
