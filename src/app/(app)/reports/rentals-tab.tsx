import { getTranslations } from "next-intl/server";
import type { Period, Range } from "@/modules/reports/filters";
import { runReport } from "@/modules/reports/queries";
import { RENTAL_STATUSES, rentalsSummary } from "@/modules/reports/summary";
import { BarList, type BarItem } from "./bar-list";
import { Kpi, KpiGrid } from "./kpi";
import { ChartCard, exportHref, ReportCard } from "./report-table";

/** The orders.stage.* key for each status in the report's snake_case value. */
const STAGE_KEY = {
  active: "active",
  partially_returned: "partiallyReturned",
  payment_due: "paymentDue",
  completed: "completed",
} as const;

const COLOURS: Record<(typeof RENTAL_STATUSES)[number], string> = {
  active: "var(--dash-blue)",
  partially_returned: "var(--dash-violet)",
  payment_due: "var(--dash-red)",
  completed: "var(--dash-green)",
};

/** Orders opened in the range: counts, pieces issued and still out, and each order's status. */
export async function RentalsTab({ period, range, today }: { period: Period; range: Range; today: string }) {
  const t = await getTranslations("reports");
  const to = await getTranslations("orders");
  const rentals = await runReport("rentals", range, today);
  const s = rentalsSummary(rentals);

  const items: BarItem[] = RENTAL_STATUSES.map((key) => ({
    key,
    label: to(`stage.${STAGE_KEY[key]}`),
    value: s.byStatus[key],
    text: String(s.byStatus[key]),
    color: COLOURS[key],
  }));
  const nothing = items.every((i) => i.value === 0);

  return (
    <div className="grid grid-cols-1 gap-5">
      <KpiGrid>
        <Kpi testId="kpi-opened" label={t("kpi.opened")} value={String(s.opened)} />
        <Kpi testId="kpi-issued" label={t("kpi.issued")} value={String(s.issued)} />
        <Kpi testId="kpi-out" label={t("kpi.out")} value={String(s.out)} />
        <Kpi testId="kpi-completed" label={t("kpi.completed")} value={String(s.completed)} />
      </KpiGrid>

      <ChartCard title={t("chart.status")} emptyText={nothing ? t("chart.empty") : undefined}>
        <BarList items={items} />
      </ChartCard>

      <ReportCard name="rentals" table={rentals} csv={exportHref("rentals", period, range)} />
    </div>
  );
}
