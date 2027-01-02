import { getLocale, getTranslations } from "next-intl/server";
import { formatINR } from "@/lib/money";
import type { Period, Range } from "@/modules/reports/filters";
import { runReport } from "@/modules/reports/queries";
import { productsSummary } from "@/modules/reports/summary";
import { BarList, type BarItem } from "./bar-list";
import { Kpi, KpiGrid } from "./kpi";
import { ChartCard, exportHref, ReportCard } from "./report-table";

/** Charges by product for the period, and the stock per product as of now. */
export async function ProductsTab({ period, range, today }: { period: Period; range: Range; today: string }) {
  const t = await getTranslations("reports");
  const ml = (await getLocale()) === "ml";
  const [revenue, inventory] = await Promise.all([runReport("revenue", range, today, ml), runReport("inventory", null, today, ml)]);
  const s = productsSummary(revenue);

  const items: BarItem[] = s.top.map((x, i) => ({
    key: x.name === null ? "others" : `p${i}`,
    label: x.name ?? t("chart.others"),
    value: x.amount,
    text: formatINR(x.amount),
    color: "var(--dash-blue)",
  }));

  return (
    <div className="grid grid-cols-1 gap-5">
      <KpiGrid>
        <Kpi testId="kpi-rent" label={t("kpi.rent")} value={formatINR(s.rent)} />
        <Kpi testId="kpi-damage" label={t("kpi.damage")} value={formatINR(s.damage)} />
        <Kpi testId="kpi-discounts" label={t("kpi.discounts")} value={formatINR(s.discounts)} />
        <Kpi testId="kpi-charged" label={t("kpi.charged")} value={formatINR(s.charged)} />
      </KpiGrid>

      <ChartCard title={t("chart.top")} description={t("chart.topHint")} emptyText={items.length === 0 ? t("chart.empty") : undefined}>
        <BarList items={items} />
      </ChartCard>

      <ReportCard name="revenue" table={revenue} csv={exportHref("revenue", period, range)} />
      <ReportCard name="inventory" table={inventory} csv={exportHref("inventory", period, range)} />
    </div>
  );
}
