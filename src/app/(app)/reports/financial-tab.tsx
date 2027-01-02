import { getLocale, getTranslations } from "next-intl/server";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import type { Period, Range } from "@/modules/reports/filters";
import { runReport } from "@/modules/reports/queries";
import { financialSummary, MODES } from "@/modules/reports/summary";
import { MoneyBars, type MoneyBucket, type MoneySeries } from "./charts";
import { Kpi, KpiGrid } from "./kpi";
import { ChartCard, exportHref, ReportCard } from "./report-table";

const COLOURS: Record<(typeof MODES)[number], string> = {
  CASH: "var(--dash-green)",
  UPI: "var(--dash-blue)",
  BANK_TRANSFER: "var(--dash-violet)",
  CHEQUE: "var(--dash-amber)",
};

/** Money: what was charged, received, refunded and the net. Charges and money are by their own dates. */
export async function FinancialTab({ period, range, today }: { period: Period; range: Range; today: string }) {
  const t = await getTranslations("reports");
  const tp = await getTranslations("payments");
  const ml = (await getLocale()) === "ml";
  const [collections, charges, payments] = await Promise.all([
    runReport("collections", range, today),
    runReport("charges", range, today),
    runReport("payments", range, today),
  ]);
  const s = financialSummary(collections, charges, range);

  const monthLabel = new Intl.DateTimeFormat(ml ? "ml-IN" : "en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
  const data: MoneyBucket[] = s.buckets.map((b) => ({
    label: s.unit === "day" ? formatDate(b.key).slice(0, 5) : monthLabel.format(new Date(`${b.key}-01T00:00:00Z`)),
    CASH: b.CASH,
    UPI: b.UPI,
    BANK_TRANSFER: b.BANK_TRANSFER,
    CHEQUE: b.CHEQUE,
  }));
  const series: MoneySeries[] = MODES.map((m) => ({
    key: m,
    label: tp(`mode.${m}`),
    color: COLOURS[m],
    total: s.buckets.reduce((sum, b) => sum + b[m], 0),
  }));
  const nothing = s.buckets.every((b) => MODES.every((m) => b[m] === 0));

  return (
    <div className="grid grid-cols-1 gap-5">
      <KpiGrid>
        <Kpi testId="kpi-charged" label={t("kpi.charged")} value={formatINR(s.charged)} />
        <Kpi testId="kpi-received" label={t("kpi.received")} value={formatINR(s.received)} />
        <Kpi testId="kpi-refunded" label={t("kpi.refunded")} value={formatINR(s.refunded)} />
        <Kpi testId="kpi-net" label={t("kpi.net")} value={formatINR(s.net)} />
      </KpiGrid>

      <ChartCard
        title={t("chart.money")}
        description={t(s.unit === "day" ? "chart.moneyDay" : "chart.moneyMonth")}
        emptyText={nothing ? t("chart.empty") : undefined}
      >
        <MoneyBars data={data} series={series} />
      </ChartCard>

      <ReportCard name="collections" table={collections} csv={exportHref("collections", period, range)} />
      <ReportCard name="charges" table={charges} csv={exportHref("charges", period, range)} />
      <ReportCard name="payments" table={payments} csv={exportHref("payments", period, range)} />
    </div>
  );
}
