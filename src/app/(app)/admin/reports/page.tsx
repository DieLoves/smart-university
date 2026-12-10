import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { requireRole } from "@/server/auth/session";
import { listFacultiesForSelect, listGroupsForSelect } from "@/server/structure/queries";
import {
  DEBT_REASONS,
  EXAM_KINDS,
  PERFORMANCE_BY,
  REPORT_TABS,
  getReport,
  parseReportParams,
  type ColumnFormat,
  type ReportCell,
  type ReportParams,
  type ReportTable,
} from "@/server/reports/queries";
import { PAGE_SIZE, type SP } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar, type Filter } from "@/components/common/filter-bar";
import { PageHeader } from "@/components/common/page-header";
import { Pagination } from "@/components/common/pagination";
import { StatCard } from "@/components/common/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Отчёты" };

/*
 * Шесть отчётов ТЗ §4.9 на вкладках (?tab=…). Фильтры — в адресной строке, как во всех списках
 * админки; «Скачать CSV» выгружает всю выборку текущего фильтра, «Печать / PDF» — window.print().
 */
export default function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Отчёты" description="Студенты, рейтинг, посещаемость, успеваемость, экзамены и нагрузка преподавателей." />
      <Suspense fallback={<ReportsSkeleton />}>
        <ReportsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const NUMBER_FORMATS: Record<ColumnFormat, Intl.NumberFormat> = {
  int: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }),
  dec1: new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  dec2: new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

function show(value: ReportCell, format?: ColumnFormat): string {
  if (value === null || value === "") return "—";
  return typeof value === "number" && format ? NUMBER_FORMATS[format].format(value) : String(value);
}

/** Параметры адреса без пустых значений и без page — для ссылки «Скачать CSV». */
function queryOf(sp: SP, drop: string[] = []): string {
  const entries = Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && v && !drop.includes(k) ? [[k, v]] : []));
  return new URLSearchParams(entries).toString();
}

async function ReportsContent({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const params = parseReportParams(sp);

  // Отчёт не зависит от списков фильтров — запросы идут параллельно.
  const [faculties, allGroups, report] = await Promise.all([
    listFacultiesForSelect(),
    listGroupsForSelect(),
    getReport(params),
  ]);
  const groups = params.facultyId ? allGroups.filter((g) => g.facultyId === params.facultyId) : allGroups;
  // Сменили факультет, а группа осталась от прежнего — убираем её из адреса (как на странице «Студенты»).
  if (params.groupId && !groups.some((g) => g.id === params.groupId)) {
    const query = queryOf(sp, ["group", "page"]);
    redirect(query ? `/admin/reports?${query}` : "/admin/reports");
  }

  const exportQuery = queryOf({ ...sp, tab: params.tab }, ["page"]);

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Отчёты" className="flex flex-wrap gap-2 print:hidden">
        {REPORT_TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "students" ? "/admin/reports" : `/admin/reports?tab=${t.key}`}
            aria-current={params.tab === t.key ? "page" : undefined}
            className={cn(buttonVariants({ variant: params.tab === t.key ? "secondary" : "outline" }), "h-9")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
        <FilterBar search={params.tab === "load" ? { placeholder: "Преподаватель или кафедра" } : undefined} filters={filtersOf(params, faculties, groups)} />
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <a href={`/admin/reports/export?${exportQuery}`} className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
            <Download aria-hidden />
            Скачать CSV (Excel)
          </a>
          <PrintButton />
        </div>
      </div>

      <h2 className="font-display text-xl font-semibold tracking-tight">{report.title}</h2>

      <div className="grid gap-4 sm:grid-cols-3">
        {report.stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={show(s.value, s.format)} hint={s.hint} />
        ))}
      </div>

      {report.extra ? <ReportTableView table={report.extra} /> : null}

      <section aria-label={report.main.title} className="flex flex-col gap-3">
        {report.extra ? <h3 className="text-lg font-semibold">{report.main.title}</h3> : null}
        <ReportTableView table={report.main} />
        <div className="print:hidden">
          <Pagination page={report.main.page} total={report.main.total} pageSize={PAGE_SIZE} />
        </div>
      </section>
    </div>
  );
}

function ReportTableView({ table }: { table: ReportTable }) {
  return (
    <DataTable
      label={table.title}
      columns={table.columns.map((c) => ({ key: c.key, header: c.header, className: c.format ? "text-right tabular-nums" : undefined }))}
      rows={table.rows.map((r) => ({
        id: r.id,
        cells: Object.fromEntries(table.columns.map((c) => [c.key, show(r.cells[c.key], c.format)])),
      }))}
      empty={<EmptyState title="Данных нет" description="Под выбранные фильтры ничего не подходит. Измените или снимите фильтры." />}
    />
  );
}

const optionsOf = (map: Record<string, string>) => Object.entries(map).map(([value, label]) => ({ value, label }));

function filtersOf(
  p: ReportParams,
  faculties: { id: number; name: string }[],
  groups: { id: number; name: string }[],
): Filter[] {
  const faculty: Filter = { key: "faculty", label: "Факультет", options: faculties.map((f) => ({ value: String(f.id), label: f.name })) };
  const group: Filter = { key: "group", label: "Группа", options: groups.map((g) => ({ value: String(g.id), label: g.name })) };
  switch (p.tab) {
    case "students":
    case "attendance":
      return [faculty, group];
    case "rating":
      return [faculty, group, { key: "reason", label: "Причина", options: optionsOf(DEBT_REASONS) }];
    case "performance":
      return [{ key: "by", label: "Разрез", options: optionsOf(PERFORMANCE_BY), defaultValue: "faculty" }, faculty, group];
    case "exams":
      return [faculty, group, { key: "kind", label: "Вид", options: optionsOf(EXAM_KINDS) }];
    case "load":
      return [];
  }
}

function ReportsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка отчёта" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full max-w-3xl" />
      <Skeleton className="h-9 w-72" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
