import { getCurrentUser } from "@/server/auth/session";
import { getReport, parseReportParams, reportFileName, reportSections } from "@/server/reports/queries";
import { toCsv } from "@/server/reports/csv";
import type { SP } from "@/lib/search-params";

/*
 * GET /admin/reports/export?tab=…&<фильтры отчёта> → CSV всей выборки текущего фильтра.
 * Route handler не проходит через layout админки, поэтому роль проверяется здесь:
 * нет сессии — 401, не администратор — 403.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Нужно войти в систему", { status: 401 });
  if (user.role !== "admin") return new Response("Отчёты доступны только администратору", { status: 403 });

  const sp: SP = Object.fromEntries(new URL(request.url).searchParams.entries());
  const params = parseReportParams(sp);
  const report = await getReport(params, "all");
  const today = new Date().toISOString().slice(0, 10);

  return new Response(toCsv(reportSections(report)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${reportFileName(params.tab, today)}"`,
      "Cache-Control": "no-store",
    },
  });
}
