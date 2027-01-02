import { getTranslations } from "next-intl/server";
import { formatINR } from "@/lib/money";
import type { Period, Range } from "@/modules/reports/filters";
import { runReport } from "@/modules/reports/queries";
import { byCustomer, outstandingSummary } from "@/modules/reports/summary";
import { AgeingBars } from "./charts";
import { Kpi, KpiGrid } from "./kpi";
import { ChartCard, exportHref, ReportCard } from "./report-table";

/**
 * What is owed today. The dates (when set) only choose which orders are
 * counted, by the day each was opened. Balances are always as of today.
 */
export async function OutstandingTab({ period, range, today }: { period: Period; range: Range | null; today: string }) {
  const t = await getTranslations("reports");
  const balances = await runReport("balances", range, today);
  const s = outstandingSummary(balances);
  const customers = byCustomer(balances);

  const ageing = [
    { label: t("chart.age.d7"), value: s.ageing.d7 },
    { label: t("chart.age.d30"), value: s.ageing.d30 },
    { label: t("chart.age.d60"), value: s.ageing.d60 },
    { label: t("chart.age.older"), value: s.ageing.older },
  ];
  const nothing = ageing.every((a) => a.value === 0);

  return (
    <div className="grid grid-cols-1 gap-5">
      <KpiGrid>
        <Kpi testId="kpi-outstanding" label={t("kpi.outstanding")} value={formatINR(s.total)} />
        <Kpi testId="kpi-returned-due" label={t("kpi.returnedDue")} value={formatINR(s.returnedDue)} />
        <Kpi testId="kpi-open-due" label={t("kpi.openDue")} value={formatINR(s.openDue)} />
        <Kpi testId="kpi-refund-due" label={t("kpi.refundDue")} value={formatINR(s.refundDue)} />
      </KpiGrid>

      <ChartCard title={t("chart.ageing")} description={t("chart.ageingHint")} emptyText={nothing ? t("chart.emptyAgeing") : undefined}>
        <AgeingBars data={ageing} seriesLabel={t("chart.ageSeries")} />
        <ul data-testid="ageing" className="sr-only">
          {ageing.map((a) => (
            <li key={a.label}>{`${a.label}: ${formatINR(a.value)}`}</li>
          ))}
        </ul>
      </ChartCard>

      <ReportCard name="balances" table={balances} csv={exportHref("balances", period, range)} />
      <ReportCard name="customers" table={customers} csv={exportHref("customers", period, range)} />
    </div>
  );
}
