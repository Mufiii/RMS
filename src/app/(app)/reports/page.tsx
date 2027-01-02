import { getTranslations } from "next-intl/server";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { businessToday, formatDate } from "@/lib/dates";
import { requirePagePermission } from "@/modules/auth/session";
import { periodsFor, rangeParams, resolveRange, resolveTab, TABS, type Range } from "@/modules/reports/filters";
import { FinancialTab } from "./financial-tab";
import { OutstandingTab } from "./outstanding-tab";
import { ProductsTab } from "./products-tab";
import { RentalsTab } from "./rentals-tab";
import { ReportFilters } from "./report-filters";

/** Admin reports: four tabs (Financial, Rentals, Outstanding, Products), each with a period, KPIs, a chart and tables. */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requirePagePermission("report.view");
  const t = await getTranslations("reports");
  const sp = await searchParams;
  const tab = resolveTab(sp);
  const today = businessToday();
  const { period, range, cut } = resolveRange(tab, sp, today);

  // Only Outstanding can have no range ("all time"); the other tabs always get one.
  const span: Range = range ?? { from: today, to: today };
  const periodLabel = !range ? t("range.all") : range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} – ${formatDate(range.to)}`;

  const tabs = TABS.map((key) => {
    const params = new URLSearchParams({ tab: key, ...rangeParams(key, period, range) });
    return { key, label: t(`tabs.${key}`), href: `/reports?${params}`, active: key === tab };
  });

  const body = {
    financial: <FinancialTab period={period} range={span} today={today} />,
    rentals: <RentalsTab period={period} range={span} today={today} />,
    outstanding: <OutstandingTab period={period} range={range} today={today} />,
    products: <ProductsTab period={period} range={span} today={today} />,
  }[tab];

  return (
    <>
      <PageHeader title={t("title")}>{tab === "outstanding" ? t("openedSubtitle", { period: periodLabel }) : periodLabel}</PageHeader>

      <FilterTabs label={t("title")} tabs={tabs} className="mb-4" />

      <ReportFilters
        key={`${tab}|${period}|${range?.from ?? ""}|${range?.to ?? ""}`}
        tab={tab}
        period={period}
        periods={periodsFor(tab)}
        from={range?.from ?? ""}
        to={range?.to ?? ""}
        today={today}
      />

      {cut && range && <Notice tone="info">{t("rangeCut", { from: formatDate(range.from), to: formatDate(range.to) })}</Notice>}
      {tab === "outstanding" && <Notice tone="info">{t("asOf", { date: formatDate(today) })}</Notice>}

      {body}
    </>
  );
}
