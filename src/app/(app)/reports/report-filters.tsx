"use client";

import Form from "next/form";
import type { ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Period, Tab } from "@/modules/reports/filters";

const SELECT =
  "h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

const submit = (e: ChangeEvent<HTMLSelectElement>) => e.currentTarget.form?.requestSubmit();

/**
 * Period picker above the tab content, as one GET form so the period lives in
 * the URL. The select applies as soon as it changes; custom dates apply with
 * the Show button.
 */
export function ReportFilters({
  tab,
  period,
  periods,
  from,
  to,
  today,
}: {
  tab: Tab;
  period: Period;
  periods: readonly Period[];
  from: string;
  to: string;
  today: string;
}) {
  const t = useTranslations("reports");
  const custom = period === "custom";
  return (
    <Form action="/reports" role="search" className="mb-4 flex flex-wrap items-center gap-2">
      <input type="hidden" name="tab" value={tab} />
      <select name="range" defaultValue={period} onChange={submit} aria-label={t("period")} className={SELECT}>
        {periods.map((p) => (
          <option key={p} value={p}>
            {t(`range.${p}`)}
          </option>
        ))}
      </select>
      {custom && (
        <>
          <Input type="date" name="from" defaultValue={from} max={today} aria-label={t("from")} className="w-40" />
          <Input type="date" name="to" defaultValue={to} max={today} aria-label={t("to")} className="w-40" />
        </>
      )}
      <Button type="submit" variant="outline" size="lg" className={custom ? undefined : "sr-only"}>
        {t("show")}
      </Button>
    </Form>
  );
}
