"use client";

import Form from "next/form";
import type { ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PERIODS, type PaymentTab, type Period } from "@/modules/payments/filters";
import { PAYMENT_MODES } from "@/modules/payments/schema";

const SELECT =
  "h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

const submit = (e: ChangeEvent<HTMLSelectElement>) => e.currentTarget.form?.requestSubmit();

/**
 * Search, method and period above the transactions table, as one GET form so
 * the filters live in the URL. The selects apply as soon as they change; the
 * search box and custom dates apply on Enter or with the button.
 */
export function PaymentFilters({
  q,
  mode,
  period,
  tab,
  from,
  to,
  today,
}: {
  q: string;
  mode: string;
  period: Period;
  tab: PaymentTab;
  from?: string;
  to?: string;
  today: string;
}) {
  const t = useTranslations("payments");
  return (
    <Form action="/payments" role="search" className="flex flex-wrap items-center gap-2 px-5 py-4">
      {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
      <div className="relative min-w-56 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input name="q" type="search" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("search")} className="pl-9" autoComplete="off" />
      </div>
      <select name="mode" defaultValue={mode} onChange={submit} aria-label={t("methodCol")} className={SELECT}>
        <option value="">{t("allMethods")}</option>
        {PAYMENT_MODES.map((m) => (
          <option key={m} value={m}>
            {t(`mode.${m}`)}
          </option>
        ))}
      </select>
      <select name="range" defaultValue={period} onChange={submit} aria-label={t("period")} className={SELECT}>
        {PERIODS.map((p) => (
          <option key={p} value={p}>
            {t(`range.${p}`)}
          </option>
        ))}
      </select>
      {period === "custom" && (
        <>
          <Input type="date" name="from" defaultValue={from} max={today} aria-label={t("from")} className="w-40" />
          <Input type="date" name="to" defaultValue={to} max={today} aria-label={t("to")} className="w-40" />
        </>
      )}
      <Button type="submit" variant="outline" size="lg" className={period === "custom" ? undefined : "sr-only"}>
        {t("apply")}
      </Button>
    </Form>
  );
}
