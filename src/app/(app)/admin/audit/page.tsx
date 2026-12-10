import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/server/auth/session";
import { listActions, listLogins, parseDay, type ActionRow, type LoginRow } from "@/server/audit/queries";
import {
  AUDIT_OPERATIONS,
  AUDIT_TABLES,
  LOGIN_REASONS,
  fieldLabel,
  auditValue,
  isAuditOperation,
  isAuditTable,
  tableLabel,
} from "@/server/audit/labels";
import { PAGE_SIZE, spPage, spString, type SP } from "@/lib/search-params";
import { formatDateTime } from "@/lib/format";
import { resolveFilterValue } from "@/lib/filter-value";
import { cn } from "@/lib/utils";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Журнал входов и действий" };

const RESULT_OPTIONS = [
  { value: "ok", label: "Успешные" },
  { value: "fail", label: "Неудачные" },
];
const TABLE_OPTIONS = Object.entries(AUDIT_TABLES).map(([value, label]) => ({ value, label }));
const OPERATION_OPTIONS = Object.entries(AUDIT_OPERATIONS).map(([value, label]) => ({ value, label }));

export default function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Журнал входов и действий"
        description="Кто и когда входил в систему и что менял в данных. Записи журнала нельзя изменить или удалить."
      />
      <Suspense fallback={<AuditSkeleton />}>
        <AuditContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AuditContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const tab = spString(sp, "tab") === "actions" ? "actions" : "logins";
  const from = parseDay(spString(sp, "from"));
  const to = parseDay(spString(sp, "to"));
  const q = spString(sp, "q");
  const page = spPage(sp);

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Разделы журнала" className="flex gap-2">
        {(
          [
            ["logins", "Входы"],
            ["actions", "Действия"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={key === "logins" ? "/admin/audit" : `/admin/audit?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={cn(buttonVariants({ variant: tab === key ? "secondary" : "outline" }), "h-9")}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "logins" ? (
        <LoginsTab sp={sp} q={q} from={from} to={to} page={page} />
      ) : (
        <ActionsTab sp={sp} q={q} from={from} to={to} page={page} />
      )}
    </div>
  );
}

type TabProps = { sp: SP; q?: string; from?: string; to?: string; page: number };

async function LoginsTab({ sp, q, from, to, page }: TabProps) {
  const result = resolveFilterValue(spString(sp, "result") ?? null, RESULT_OPTIONS) || undefined;
  const data = await listLogins({ q, success: result ? result === "ok" : undefined, from, to, page });
  const filtered = Boolean(q || result || from || to);

  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <FilterBar
          search={{ placeholder: "Поиск по e-mail" }}
          filters={[{ key: "result", label: "Результат", options: RESULT_OPTIONS }]}
        />
        <DateRange sp={sp} from={from} to={to} />
      </div>
      <DataTable
        label="Журнал входов"
        columns={[
          { key: "time", header: "Время" },
          { key: "email", header: "E-mail" },
          { key: "result", header: "Результат" },
          { key: "ip", header: "IP-адрес", className: "hidden md:table-cell" },
        ]}
        rows={data.rows.map((r) => loginCells(r))}
        empty={
          filtered ? (
            <EmptyState title="Записей не нашли" description="Измените запрос или снимите фильтры." />
          ) : (
            <EmptyState title="Входов пока не было" description="Здесь появятся попытки входа в систему." />
          )
        }
      />
      <Pagination page={data.page} total={data.total} pageSize={PAGE_SIZE} />
    </>
  );
}

function loginCells(r: LoginRow) {
  return {
    id: r.id,
    cells: {
      time: <span className="whitespace-nowrap tabular-nums">{formatDateTime(r.createdAt)}</span>,
      email: <span className="break-all">{r.emailAttempted}</span>,
      result: (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant={r.success ? "secondary" : "destructive"}>{r.success ? "Успешно" : "Отказ"}</Badge>
          {r.reason ? <span className="text-xs text-muted-foreground">{LOGIN_REASONS[r.reason] ?? r.reason}</span> : null}
        </div>
      ),
      ip: (
        <span className="tabular-nums" title={r.userAgent ?? undefined}>
          {r.ip ?? "—"}
        </span>
      ),
    },
  };
}

async function ActionsTab({ sp, q, from, to, page }: TabProps) {
  const tableParam = spString(sp, "table");
  const operationParam = spString(sp, "operation");
  const table = isAuditTable(tableParam) ? tableParam : undefined;
  const operation = isAuditOperation(operationParam) ? operationParam : undefined;
  const data = await listActions({ table, operation, actor: q, from, to, page });
  const filtered = Boolean(q || table || operation || from || to);

  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <FilterBar
          search={{ placeholder: "Кто выполнил: имя или e-mail" }}
          filters={[
            { key: "table", label: "Таблица", options: TABLE_OPTIONS },
            { key: "operation", label: "Операция", options: OPERATION_OPTIONS },
          ]}
        />
        <DateRange sp={sp} from={from} to={to} />
      </div>
      <DataTable
        label="Журнал действий"
        columns={[
          { key: "time", header: "Время" },
          { key: "actor", header: "Кто", className: "hidden sm:table-cell" },
          { key: "what", header: "Что" },
          { key: "changes", header: "Изменения" },
        ]}
        rows={data.rows.map((r) => actionCells(r))}
        empty={
          filtered ? (
            <EmptyState title="Записей не нашли" description="Измените запрос или снимите фильтры." />
          ) : (
            <EmptyState title="Действий пока нет" description="Здесь появятся изменения данных." />
          )
        }
      />
      <Pagination page={data.page} total={data.total} pageSize={PAGE_SIZE} />
    </>
  );
}

const OPERATION_VARIANT = { INSERT: "secondary", UPDATE: "outline", DELETE: "destructive" } as const;

function actorLabel(r: ActionRow) {
  return r.actor ? (
    <>
      <p className="font-medium">{r.actor.name}</p>
      <p className="text-xs break-all text-muted-foreground">{r.actor.email}</p>
    </>
  ) : (
    <p className="text-muted-foreground">Система ({r.dbUser})</p>
  );
}

function actionCells(r: ActionRow) {
  const op = r.operation as keyof typeof AUDIT_OPERATIONS;
  const preview = r.changes.slice(0, 2);
  const text = (field: string, v: unknown) => auditValue(r.tableName, field, v, formatDateTime);
  return {
    id: r.id,
    cells: {
      time: <span className="whitespace-nowrap tabular-nums">{formatDateTime(r.createdAt)}</span>,
      actor: <div className="min-w-0 whitespace-normal">{actorLabel(r)}</div>,
      what: (
        <div className="min-w-0 py-1.5 whitespace-normal">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{tableLabel(r.tableName)}</span>
            <Badge variant={OPERATION_VARIANT[op] ?? "outline"}>{AUDIT_OPERATIONS[op] ?? r.operation}</Badge>
          </div>
          {r.recordId !== null ? <p className="text-xs text-muted-foreground">Запись № {r.recordId}</p> : null}
          <div className="mt-1 sm:hidden">{actorLabel(r)}</div>
        </div>
      ),
      changes:
        r.changes.length === 0 ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <details className="group min-w-0 py-1.5 whitespace-normal">
            <summary className="cursor-pointer text-sm marker:text-muted-foreground">
              {preview.map((c, i) => (
                <span key={c.field}>
                  {i > 0 ? "; " : ""}
                  {fieldLabel(c.field)}
                  {op === "UPDATE" ? `: ${text(c.field, c.from)} → ${text(c.field, c.to)}` : `: ${text(c.field, c.to ?? c.from)}`}
                </span>
              ))}
              {r.changes.length > preview.length ? (
                <span className="text-muted-foreground"> и ещё {r.changes.length - preview.length}</span>
              ) : null}
            </summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-muted/50 p-3 text-sm">
              {r.changes.map((c) => (
                <div key={c.field} className="col-span-2 grid grid-cols-subgrid">
                  <dt className="text-muted-foreground">{fieldLabel(c.field)}</dt>
                  <dd className="break-words">
                    {op === "UPDATE" ? `${text(c.field, c.from)} → ${text(c.field, c.to)}` : text(c.field, c.to ?? c.from)}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        ),
    },
  };
}

/**
 * Период «с — по»: обычная GET-форма. Остальные параметры адреса (вкладка, поиск, фильтры) идут
 * скрытыми полями, страница сбрасывается.
 */
function DateRange({ sp, from, to }: { sp: SP; from?: string; to?: string }) {
  const keep = Object.entries(sp).flatMap(([k, v]) =>
    typeof v === "string" && v && !["from", "to", "page"].includes(k) ? [[k, v] as const] : [],
  );
  return (
    <form method="get" action="/admin/audit" className="flex flex-wrap items-center gap-2">
      {keep.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        С
        <Input type="date" name="from" defaultValue={from ?? ""} aria-label="С даты" className="h-9 w-auto bg-card" />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        по
        <Input type="date" name="to" defaultValue={to ?? ""} aria-label="По дату" className="h-9 w-auto bg-card" />
      </label>
      <Button type="submit" variant="outline" className="h-9">
        Применить
      </Button>
    </form>
  );
}

function AuditSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка журнала" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
