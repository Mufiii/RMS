import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowDownLeft, ArrowUpRight, Banknote, IndianRupee, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { NumberedPagination } from "@/components/list-controls";
import { PageHeader } from "@/components/page-header";
import { SlipNo } from "@/components/slip-no";
import { Pill, StatTile, type Tone } from "@/components/stat-tile";
import { businessToday, formatDate, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requirePagePermission } from "@/modules/auth/session";
import { PAYMENT_TABS, PERIODS, periodRange, type PaymentTab, type Period } from "@/modules/payments/filters";
import { listPayments, paymentTotals } from "@/modules/payments/queries";
import { PAYMENT_MODES } from "@/modules/payments/schema";
import { PaymentFilters } from "./payment-filters";
import { PaymentRowActions } from "./row-actions";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const TYPE_TONE: Record<"ADVANCE" | "PAYMENT" | "REFUND", Tone> = { ADVANCE: "green", PAYMENT: "blue", REFUND: "red" };

/** Money taken and given back: totals for a period, then every receipt and refund in it. */
export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  await requirePagePermission("payment.create");
  const t = await getTranslations("payments");
  const sp = await searchParams;
  const today = businessToday();

  const q = one(sp.q).slice(0, 100);
  const mode = PAYMENT_MODES.find((m) => m === one(sp.mode));
  const tab: PaymentTab = PAYMENT_TABS.find((x) => x === one(sp.tab)) ?? "all";
  const period: Period = PERIODS.find((x) => x === one(sp.range)) ?? "today";
  const { from, to } = periodRange(period, today, one(sp.from), one(sp.to));
  const requested = Math.max(1, Math.min(10_000, Number.parseInt(one(sp.page), 10) || 1));

  const [totals, list] = await Promise.all([paymentTotals(from, to), listPayments({ from, to, q, mode, tab, page: requested })]);

  const href = (p: { tab?: PaymentTab; page?: number }) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (mode) params.set("mode", mode);
    if (period !== "today") params.set("range", period);
    if (period === "custom" && from && to) {
      params.set("from", from);
      params.set("to", to);
    }
    const nextTab = p.tab ?? tab;
    if (nextTab !== "all") params.set("tab", nextTab);
    if (p.page && p.page > 1) params.set("page", String(p.page));
    const qs = params.toString();
    return qs ? `/payments?${qs}` : "/payments";
  };

  const periodLabel =
    from && to ? (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`) : t("range.all");
  const otherModes = PAYMENT_MODES.filter((m) => m !== "CASH")
    .map((m) => `${t(`mode.${m}`)} ${formatINR(totals.netByMode[m])}`)
    .join(" · ");

  return (
    <>
      <PageHeader title={t("title")}>{t("periodTitle", { period: periodLabel })}</PageHeader>

      <div className="grid gap-5">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatTile
            compact
            testId="pay-in"
            tone="green"
            icon={ArrowDownLeft}
            label={t("totalIn")}
            value={formatINR(totals.received)}
            detail={t("receiptCount", { count: totals.receipts })}
          />
          <StatTile
            compact
            testId="pay-out"
            tone="red"
            icon={ArrowUpRight}
            label={t("totalOut")}
            value={formatINR(totals.refunded)}
            detail={t("refundCount", { count: totals.refunds })}
          />
          <StatTile compact testId="pay-net" tone="blue" icon={IndianRupee} label={t("net")} value={formatINR(totals.net)} detail={t("netHint")} />
          <StatTile compact testId="pay-cash" tone="amber" icon={Banknote} label={t("netCash")} value={formatINR(totals.netByMode.CASH)} detail={otherModes} />
        </div>

        <Card className="gap-0 py-0">
          <div className="flex items-baseline justify-between gap-3 px-5 pt-5">
            <h2 className="text-lg font-semibold">{t("transactions")}</h2>
            <span className="text-sm text-muted-foreground">{t("transactionCount", { count: list.total })}</span>
          </div>
          {/* The key resets the inputs when a link changes the filters. */}
          <PaymentFilters
            key={`${q}|${mode}|${period}|${from}|${to}`}
            q={q}
            mode={mode ?? ""}
            period={period}
            tab={tab}
            from={from}
            to={to}
            today={today}
          />
          <FilterTabs
            variant="underline"
            className="px-5"
            label={t("tabsLabel")}
            tabs={PAYMENT_TABS.map((x) => ({ key: x, label: t(`tabs.${x}`), href: href({ tab: x }), active: tab === x }))}
          />

          {list.rows.length === 0 ? (
            <EmptyState icon={Wallet} title={q || mode || tab !== "all" ? t("noMatch") : t("periodNone")} className="border-t py-10" />
          ) : (
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="hidden sm:table-cell">{t("receiptNo")}</TableHead>
                    <TableHead>{t("customerOrder")}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t("typeCol")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("methodCol")}</TableHead>
                    <TableHead className="text-right">{t("amountCol")}</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">{t("actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody data-testid="day-payments">
                  {list.rows.map((p) => {
                    const voided = p.status === "VOIDED";
                    const refund = p.type === "REFUND";
                    return (
                      <TableRow key={p.id} className={cn(voided && "text-muted-foreground")}>
                        <TableCell className="hidden sm:table-cell">
                          <Link href={`/print/receipt/${p.id}`} target="_blank" className="focus-visible:outline-2 focus-visible:outline-ring">
                            <SlipNo muted={voided}>{p.receiptNo}</SlipNo>
                          </Link>
                          <div className="mt-1 text-xs text-muted-foreground tabular-nums">{formatDate(fromDbDate(p.paymentDate))}</div>
                        </TableCell>
                        <TableCell className="max-w-64 whitespace-normal">
                          <Link href={`/customers/${p.customer.id}`} className="font-medium underline-offset-4 hover:underline">
                            {p.customer.name}
                          </Link>
                          <div className="text-[13px] text-muted-foreground">
                            <Link href={`/orders/${p.order.id}`} className="underline-offset-4 hover:underline">
                              {p.order.orderNo}
                            </Link>
                            <span className="sm:hidden">
                              {" "}
                              · {t(`type.${p.type}`)} · {t(`mode.${p.mode}`)}
                            </span>
                          </div>
                          {voided && (
                            <div className="text-xs text-destructive">{t("voidedBy", { name: p.voidedBy?.fullName ?? "—", reason: p.voidReason ?? "" })}</div>
                          )}
                          {/* Phones have no receipt column: the number sits here and still opens the slip. */}
                          <Link href={`/print/receipt/${p.id}`} target="_blank" className="mt-1 inline-block sm:hidden">
                            <SlipNo muted={voided}>{p.receiptNo}</SlipNo>
                          </Link>
                          <div className="text-xs text-muted-foreground tabular-nums sm:hidden">{formatDate(fromDbDate(p.paymentDate))}</div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <Pill tone={voided ? "muted" : TYPE_TONE[p.type]}>{t(`type.${p.type}`)}</Pill>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {t(`mode.${p.mode}`)}
                          <div className="text-xs text-muted-foreground">{p.receivedBy.fullName}</div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-semibold tabular-nums",
                            voided ? "line-through" : refund ? "text-(--dash-red)" : "text-(--dash-green)",
                          )}
                        >
                          {refund ? "−" : "+"}
                          {formatINR(toPaise(p.amount))}
                        </TableCell>
                        <TableCell className="hidden text-right sm:table-cell">
                          <PaymentRowActions id={p.id} receiptNo={p.receiptNo} orderId={p.order.id} customerId={p.customer.id} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {list.total > 0 && (
            <NumberedPagination
              summary={t("showing", { shown: list.rows.length, total: list.total })}
              page={list.page}
              pages={list.pages}
              href={(page) => href({ page })}
              labels={{ prev: t("prev"), next: t("next") }}
            />
          )}
        </Card>
      </div>
    </>
  );
}
