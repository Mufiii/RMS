import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PrintLinks } from "@/components/print-links";
import { SlipNo } from "@/components/slip-no";
import { formatDate, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { orderInvoices } from "@/modules/invoices/queries";
import type { Statement } from "@/modules/invoices/statement";
import type { orderPayments } from "@/modules/payments/queries";

type Payments = Awaited<ReturnType<typeof orderPayments>>;
type Invoices = Awaited<ReturnType<typeof orderInvoices>>;

/** Owed (red), excess (amber) or settled (green) — always with the word next to it. */
function balanceTone(balance: number, invoiced: boolean) {
  if (balance > 0) return "text-(--dash-red)";
  if (balance < 0) return "text-[color-mix(in_oklch,var(--dash-amber),black_25%)]";
  return invoiced ? "text-(--dash-green)" : "";
}

/**
 * Everything about money on one card: what is owed (the running statement
 * while open, the invoice once billed), every payment and refund, and the
 * order's invoices.
 */
export async function MoneyCard({
  orderId,
  statement: s,
  liveInvoice,
  invoices,
  payments,
  received,
  refunded,
  balance,
  canPrint,
}: {
  orderId: number;
  statement: Statement | null;
  liveInvoice: Invoices[number] | undefined;
  invoices: Invoices;
  payments: Payments;
  received: number;
  refunded: number;
  balance: number;
  canPrint: boolean;
}) {
  const t = await getTranslations("payments");
  const ti = await getTranslations("invoices");
  const to = await getTranslations("orders");
  const invoiced = !!liveInvoice;
  const due = liveInvoice ? toPaise(liveInvoice.total) : (s?.total ?? 0);
  const balanceLabel = balance < 0 ? t("excess") : t("balance");
  const balanceValue = balance === 0 && invoiced ? t("settled") : formatINR(Math.abs(balance));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{to("moneyTitle")}</CardTitle>
        <CardDescription>{s && !invoiced ? ti("statementAsOf", { date: formatDate(s.today) }) : liveInvoice ? <SlipNo>{liveInvoice.invoiceNo}</SlipNo> : null}</CardDescription>
        {canPrint && (s || liveInvoice) && (
          <CardAction>
            {liveInvoice ? <PrintLinks doc="invoice" id={liveInvoice.id} /> : <PrintLinks doc="statement" id={orderId} />}
          </CardAction>
        )}
      </CardHeader>

      <CardContent className="grid gap-5 text-sm">
        {s && !invoiced ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 tabular-nums" data-testid="statement-totals">
            <dt className="text-muted-foreground">{ti("returnedRent")}</dt>
            <dd className="text-right">{formatINR(s.returnedRent)}</dd>
            <dt className="text-muted-foreground">{ti("accruedRent")}</dt>
            <dd className="text-right">{formatINR(s.accruedRent)}</dd>
            <dt className="text-muted-foreground">{ti("damageTotal")}</dt>
            <dd className="text-right">{formatINR(s.damageTotal)}</dd>
            <dt className="mt-1 border-t pt-2 font-semibold">{ti("totalSoFar")}</dt>
            <dd className="mt-1 border-t pt-2 text-right font-semibold">{formatINR(s.total)}</dd>
            <dt className="text-muted-foreground">{t("received")}</dt>
            <dd className="text-right">− {formatINR(received)}</dd>
            {refunded > 0 && (
              <>
                <dt className="text-muted-foreground">{t("refunded")}</dt>
                <dd className="text-right">+ {formatINR(refunded)}</dd>
              </>
            )}
            <BalanceRow label={balanceLabel} value={balanceValue} tone={balanceTone(balance, invoiced)} />
          </dl>
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 tabular-nums" data-testid="money-summary">
            <dt className="text-muted-foreground">{invoiced ? t("billed") : t("soFar")}</dt>
            <dd className="text-right">{formatINR(due)}</dd>
            <dt className="text-muted-foreground">{t("received")}</dt>
            <dd className="text-right">{formatINR(received)}</dd>
            {refunded > 0 && (
              <>
                <dt className="text-muted-foreground">{t("refunded")}</dt>
                <dd className="text-right">{formatINR(refunded)}</dd>
              </>
            )}
            <BalanceRow label={balanceLabel} value={balanceValue} tone={balanceTone(balance, invoiced)} />
          </dl>
        )}

        <section className="grid gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("paymentsTitle")}</h3>
          {payments.length === 0 ? (
            <p className="text-muted-foreground">{t("none")}</p>
          ) : (
            <ul className="divide-y rounded-lg border" data-testid="payments">
              {payments.map((p) => {
                const voided = p.status === "VOIDED";
                return (
                  <li key={p.id} className={cn("grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 px-3 py-2.5", voided && "text-muted-foreground")}>
                    <span className="flex flex-wrap items-center gap-x-1.5">
                      <Link href={`/print/receipt/${p.id}`} target="_blank" className="rounded-md focus-visible:outline-2 focus-visible:outline-ring">
                        <SlipNo muted={voided}>{p.receiptNo}</SlipNo>
                      </Link>{" "}
                      <span className={cn(voided && "line-through")}>
                        · {t(`type.${p.type}`)} · {t(`mode.${p.mode}`)}
                      </span>
                      {p.reference && <span className="text-muted-foreground">· {p.reference}</span>}
                    </span>
                    <span
                      className={cn(
                        "text-right font-semibold tabular-nums",
                        p.type === "REFUND" && "text-[color-mix(in_oklch,var(--dash-amber),black_25%)]",
                        voided && "font-normal line-through",
                      )}
                    >
                      {p.type === "REFUND" ? "− " : ""}
                      {formatINR(toPaise(p.amount))}
                    </span>
                    <span className="col-span-2 text-xs text-muted-foreground">
                      {formatDate(fromDbDate(p.paymentDate))} · {p.receivedBy.fullName}
                      {p.notes && <> · “{p.notes}”</>}
                      {voided && <> · {t("voidedBy", { name: p.voidedBy?.fullName ?? "—", reason: p.voidReason ?? "" })}</>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {invoices.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{ti("invoicesTitle")}</h3>
            <ul className="divide-y rounded-lg border" data-testid="order-invoices">
              {invoices.map((i) => {
                const cancelled = i.status === "CANCELLED";
                return (
                  <li key={i.id} className={cn("grid grid-cols-[1fr_auto] items-center gap-x-3 px-3 py-2.5", cancelled && "text-muted-foreground")}>
                    <span className="flex flex-wrap items-center gap-x-1.5">
                      <Link href={`/invoices/${i.id}`} className="rounded-md focus-visible:outline-2 focus-visible:outline-ring">
                        <SlipNo muted={cancelled}>{i.invoiceNo}</SlipNo>
                      </Link>{" "}
                      <span>
                        · {formatDate(fromDbDate(i.invoiceDate))} · {ti(`statusName.${i.status}`)}
                        {i.cancelReason && <> — “{i.cancelReason}”</>}
                      </span>
                    </span>
                    <span className={cn("font-semibold tabular-nums", cancelled && "font-normal line-through")}>{formatINR(toPaise(i.total))}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

function BalanceRow({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <>
      <dt className="mt-1 self-center border-t pt-3 text-base font-semibold">{label}</dt>
      <dd className={cn("mt-1 border-t pt-3 text-right text-xl font-semibold tracking-tight", tone)}>{value}</dd>
    </>
  );
}
