import type { NextRequest } from "next/server";
import { getLocale } from "next-intl/server";
import { businessToday } from "@/lib/dates";
import { ForbiddenError } from "@/lib/errors";
import { requireActionPermission } from "@/modules/auth/session";
import { presenter, translateCells } from "@/modules/reports/present";
import { REPORTS, RANGED, resolveRange, tabOf, type Range, type ReportName } from "@/modules/reports/filters";
import { runReport } from "@/modules/reports/queries";
import { toCsv } from "@/modules/reports/table";

/** The file name: the dates the CSV covers. Outstanding says whether it is all time or only the orders opened in a range. */
function fileName(name: ReportName, range: Range | null, today: string): string {
  if (RANGED.has(name) && range) return `${name}_${range.from}_to_${range.to}.csv`;
  if ((name === "balances" || name === "customers") && range) return `${name}_${today}_opened_${range.from}_to_${range.to}.csv`;
  return `${name}_${today}.csv`;
}

/** GET /api/reports/{name}?range=&from=&to= → the report as CSV (opens in Excel / Google Sheets). Admin only. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/reports/[report]">) {
  const { report } = await ctx.params;
  if (!(REPORTS as readonly string[]).includes(report)) return new Response("Not found", { status: 404 });
  try {
    await requireActionPermission("report.view");
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    throw e;
  }
  const name = report as ReportName;
  const today = businessToday();
  // No parameters = the tab's default period (this month; all time for outstanding).
  const { range } = resolveRange(tabOf(name), Object.fromEntries(req.nextUrl.searchParams), today);
  const ml = (await getLocale()) === "ml";
  const table = await runReport(name, range, today, ml);
  const p = await presenter();
  const csv = toCsv(translateCells(table, p.text), table.columns.map((c) => p.header(c.key)));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName(name, range, today)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
