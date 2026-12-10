import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { PAGE_SIZE, clampPage } from "@/lib/search-params";
import { APP_TIMEZONE } from "@/lib/format";
import { diffRows, type FieldChange } from "./diff";

/*
 * Журнал входов (login_history) и журнал действий (audit_logs). Таблица действий может быть очень
 * большой, поэтому фильтры и страница — только в SQL: в память попадают лишь PAGE_SIZE строк.
 * Сортировка — «сначала новые»: (created_at DESC, id DESC), её обслуживает индекс по created_at.
 */

const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** «2026-12-10» → та же строка, если это настоящая дата; иначе undefined. */
export function parseDay(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value) ? value : undefined;
}

/** Период [from; to] включительно по календарным дням в APP_TIMEZONE. */
function periodConds(column: Prisma.Sql, from?: string, to?: string): Prisma.Sql[] {
  const conds: Prisma.Sql[] = [];
  if (from) conds.push(Prisma.sql`${column} >= (${from}::date)::timestamp AT TIME ZONE ${APP_TIMEZONE}`);
  if (to) conds.push(Prisma.sql`${column} < ((${to}::date + 1)::timestamp AT TIME ZONE ${APP_TIMEZONE})`);
  return conds;
}

const whereOf = (conds: Prisma.Sql[]) => (conds.length ? Prisma.sql`WHERE ${Prisma.join(conds, " AND ")}` : Prisma.empty);

async function paged<R>(
  from: Prisma.Sql,
  conds: Prisma.Sql[],
  page: number,
  select: Prisma.Sql,
  order: Prisma.Sql,
): Promise<{ rows: R[]; total: number; page: number }> {
  const where = whereOf(conds);
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>(Prisma.sql`SELECT count(*) AS count ${from} ${where}`);
  const total = Number(count);
  const current = clampPage(page, total, PAGE_SIZE);
  const rows =
    total === 0
      ? []
      : await prisma.$queryRaw<R[]>(
          Prisma.sql`SELECT ${select} ${from} ${where} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${(current - 1) * PAGE_SIZE}`,
        );
  return { rows, total, page: current };
}

// ---------------------------------------------------------------- входы

export type LoginRow = {
  id: number;
  emailAttempted: string;
  success: boolean;
  reason: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
};

export type LoginParams = { q?: string; success?: boolean; from?: string; to?: string; page: number };

type LoginDbRow = {
  id: number;
  email_attempted: string;
  success: boolean;
  reason: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: Date;
};

/** Попытки входа: поиск по введённому e-mail, успешные/неудачные, период, страница. */
export async function listLogins(p: LoginParams): Promise<{ rows: LoginRow[]; total: number; page: number }> {
  const conds: Prisma.Sql[] = [];
  const q = (p.q ?? "").trim();
  if (q) conds.push(Prisma.sql`email_attempted ILIKE ${likePattern(q)}`);
  if (p.success !== undefined) conds.push(Prisma.sql`success = ${p.success}`);
  conds.push(...periodConds(Prisma.sql`created_at`, p.from, p.to));

  const r = await paged<LoginDbRow>(
    Prisma.sql`FROM login_history`,
    conds,
    p.page,
    Prisma.sql`id, email_attempted, success, reason, ip, user_agent, created_at`,
    Prisma.sql`created_at DESC, id DESC`,
  );
  return {
    total: r.total,
    page: r.page,
    rows: r.rows.map((x) => ({
      id: x.id,
      emailAttempted: x.email_attempted,
      success: x.success,
      reason: x.reason,
      ip: x.ip,
      userAgent: x.user_agent,
      createdAt: x.created_at,
    })),
  };
}

// ---------------------------------------------------------------- действия

export type ActionRow = {
  id: number;
  tableName: string;
  operation: string;
  recordId: number | null;
  /** Кто выполнил: имя и e-mail учётной записи; null — действие не от пользователя приложения. */
  actor: { name: string; email: string } | null;
  dbUser: string;
  createdAt: Date;
  changes: FieldChange[];
};

export type ActionParams = {
  table?: string;
  operation?: string;
  /** Часть e-mail или имени исполнителя. */
  actor?: string;
  from?: string;
  to?: string;
  page: number;
};

type ActionDbRow = {
  id: number;
  table_name: string;
  operation: string;
  record_id: number | null;
  db_user: string;
  created_at: Date;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  actor_name: string | null;
  actor_email: string | null;
};

/** Журнал действий (триггеры audit_row): таблица, операция, исполнитель, период, страница. */
export async function listActions(p: ActionParams): Promise<{ rows: ActionRow[]; total: number; page: number }> {
  const conds: Prisma.Sql[] = [];
  if (p.table) conds.push(Prisma.sql`a.table_name = ${p.table}`);
  if (p.operation) conds.push(Prisma.sql`a.operation = ${p.operation}`);
  const actor = (p.actor ?? "").trim();
  if (actor) {
    const like = likePattern(actor);
    conds.push(Prisma.sql`(u.email ILIKE ${like} OR u.display_name ILIKE ${like} OR a.db_user ILIKE ${like})`);
  }
  conds.push(...periodConds(Prisma.sql`a.created_at`, p.from, p.to));

  const r = await paged<ActionDbRow>(
    Prisma.sql`FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id`,
    conds,
    p.page,
    Prisma.sql`a.id, a.table_name, a.operation, a.record_id, a.db_user, a.created_at, a.old_data, a.new_data,
               u.display_name AS actor_name, u.email AS actor_email`,
    Prisma.sql`a.created_at DESC, a.id DESC`,
  );
  return {
    total: r.total,
    page: r.page,
    rows: r.rows.map((x) => ({
      id: x.id,
      tableName: x.table_name,
      operation: x.operation,
      recordId: x.record_id,
      actor: x.actor_email ? { name: x.actor_name ?? x.actor_email, email: x.actor_email } : null,
      dbUser: x.db_user,
      createdAt: x.created_at,
      changes: diffRows(x.old_data, x.new_data),
    })),
  };
}
