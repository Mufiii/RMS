import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { CircleAlert, CircleCheck, FileCheck2, Package, PackageCheck, PackagePlus, ReceiptText, Undo2, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { FlashNotice } from "@/components/flash";
import { Notice } from "@/components/notice";
import { PrintLinks } from "@/components/print-links";
import { Pill, StatTile, type Tone } from "@/components/stat-tile";
import { businessToday, formatDate, formatDateTime, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { requirePagePermission } from "@/modules/auth/session";
import { formatPhone } from "@/modules/customers/phone";
import { orderInvoices } from "@/modules/invoices/queries";
import { buildStatement } from "@/modules/invoices/statement";
import { getOrder, issuableProducts, orderAuditTrail } from "@/modules/orders/queries";
import { orderStage } from "@/modules/orders/stage";
import { orderPayments, sumPayments } from "@/modules/payments/queries";
import { balance as balanceOf } from "@/modules/billing/engine";
import { OrderStageBadge } from "../status-badge";
import { CancelOrderForm, IssueForm, VoidLineForm } from "./order-forms";
import { DiscountForm, FinalizeForm } from "./settlement-forms";
import { ReturnDialog } from "./return-dialog";
import { VoidReturnForm } from "./return-form";
import { PaymentForm, RefundForm, VoidPaymentForm } from "./payment-forms";
import { BillBreakdown } from "./bill-breakdown";
import { MoneyCard } from "./money-card";
import { OrderHistory } from "./history";
import { OrderProgress, type ProgressStep } from "./order-progress";

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[id]">) {
  const me = await requirePagePermission("order.create");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const order = await getOrder(id);
  if (!order) notFound();
  const isOpen = order.status === "OPEN";
  const isCancelled = order.status === "CANCELLED";
  const [trail, invoices, payments, products] = await Promise.all([
    orderAuditTrail(id),
    orderInvoices(id),
    orderPayments(id),
    isOpen && can(me.role, "issue.create") ? issuableProducts() : Promise.resolve([]),
  ]);
  const { saved, receipt } = await searchParams;
  const t = await getTranslations("orders");
  const ti = await getTranslations("invoices");
  const tp = await getTranslations("payments");
  const tr = await getTranslations("returns");
  const ml = (await getLocale()) === "ml";

  const name = (p: { name: string; nameMl: string | null }) => (ml && p.nameMl ? p.nameMl : p.name);
  const allLines = order.issues.flatMap((i) => i.lines.map((l) => ({ ...l, issueDate: fromDbDate(i.issueDate) })));
  const activeLines = allLines.filter((l) => l.status === "ACTIVE");
  const out = activeLines.filter((l) => l.qtyReturned < l.quantity);
  const voidable = activeLines.filter((l) => l.qtyReturned === 0);
  const piecesTotal = activeLines.reduce((n, l) => n + l.quantity, 0);
  const piecesOut = out.reduce((n, l) => n + l.quantity - l.qtyReturned, 0);
  const lineLabel = (l: (typeof allLines)[number]) =>
    `${name(l.product)}${l.unit ? ` ${l.unit.serialNo}` : ` × ${l.quantity}`} · ${formatDate(l.issueDate)}`;
  const isAdmin = can(me.role, "record.void");
  const allReturned = isOpen && activeLines.length > 0 && out.length === 0;
  const statement = !isCancelled && activeLines.length > 0 ? buildStatement(order, businessToday()) : null;
  const accrued = new Map(statement?.out.map((o) => [o.id, o]));
  const liveInvoice = invoices.find((i) => i.status === "ISSUED");

  // Money: the final charges once settled, otherwise rent and charges accrued to today.
  const money = sumPayments(payments);
  const due = liveInvoice ? toPaise(liveInvoice.total) : (statement?.total ?? 0);
  const balance = balanceOf(due, [money.received], [money.refunded]);
  const stage = orderStage({ status: order.status, total: piecesTotal, out: piecesOut, balance });
  const savedReceipt = (saved === "payment" || saved === "refund") && payments.find((p) => String(p.id) === receipt);
  const activePayments = payments.filter((p) => p.status === "ACTIVE");
  const voidablePayments = activePayments.map((p) => ({
    id: p.id,
    label: `${p.receiptNo} · ${tp(`type.${p.type}`)} · ${formatINR(toPaise(p.amount))}`,
  }));
  const returnable = out.map((l) => ({
    id: l.id,
    label: `${name(l.product)}${l.unit ? ` ${l.unit.serialNo}` : ""}`,
    serial: l.unit?.serialNo ?? null,
    outstanding: l.quantity - l.qtyReturned,
    issuedOn: formatDate(l.issueDate),
    rate: t("perDay", { rate: formatINR(toPaise(l.dailyRate)) }),
  }));
  const voidableReturns = order.returns
    .filter((r) => r.status === "ACTIVE")
    .map((r) => ({
      id: r.id,
      label: `#${r.id} · ${formatDate(fromDbDate(r.returnDate))} · ${r.lines
        .map((l) => `${name(l.issueLine.product)}${l.issueLine.unit ? ` ${l.issueLine.unit.serialNo}` : ` × ${l.quantity}`}`)
        .join(", ")}`,
    }));

  const canReturn = isOpen && can(me.role, "return.create") && returnable.length > 0;
  const canInvoice = allReturned && !!statement && can(me.role, "invoice.create");
  const canPay = !isCancelled && can(me.role, "payment.create") && (isOpen || balance > 0);
  const canRefund = !!liveInvoice && balance < 0 && can(me.role, "refund.create");
  const canIssue = isOpen && can(me.role, "issue.create");

  // The one obvious next step for the counter, as the top bar's blue button.
  const next =
    canReturn
      ? { href: "#return", label: t("recordReturn"), icon: PackageCheck }
      : canInvoice
        ? { href: "#settle", label: t("finalizeCharges"), icon: FileCheck2 }
        : stage === "paymentDue" && balance > 0 && canPay
          ? { href: "#payment", label: t("takePayment"), icon: Wallet }
          : stage === "paymentDue" && canRefund
            ? { href: "#refund", label: tp("refundTitle"), icon: Undo2 }
            : piecesTotal === 0 && canIssue
              ? { href: "#issue", label: t("issueTitle"), icon: PackagePlus }
              : null;

  const steps: ProgressStep[] = [
    {
      key: "issued",
      done: piecesTotal > 0,
      detail: piecesTotal > 0 ? t("progressDetail.pieces", { count: piecesTotal }) : t("progressDetail.notYet"),
    },
    {
      key: "returned",
      done: piecesTotal > 0 && piecesOut === 0,
      detail: piecesTotal > 0 && piecesOut === 0 ? t("allBack") : t("piecesOut", { count: piecesOut }),
    },
    {
      key: "settled",
      done: !!liveInvoice && balance === 0,
      detail:
        liveInvoice && balance > 0
          ? t("balanceDue", { amount: formatINR(balance) })
          : liveInvoice && balance < 0
            ? t("balanceExcess", { amount: formatINR(-balance) })
            : liveInvoice
              ? t("balancePaid")
              : money.received > 0
                ? t("progressDetail.advance", { amount: formatINR(money.received - money.refunded) })
                : t("progressDetail.notYet"),
    },
  ];

  const balanceTile: { tone: Tone; icon: typeof CircleAlert; label: string; value: string } =
    balance > 0
      ? { tone: "red", icon: CircleAlert, label: tp("balance"), value: formatINR(balance) }
      : balance < 0
        ? { tone: "amber", icon: Undo2, label: tp("excess"), value: formatINR(-balance) }
        : liveInvoice
          ? { tone: "green", icon: CircleCheck, label: tp("balance"), value: tp("settled") }
          : { tone: "muted", icon: CircleCheck, label: tp("balance"), value: formatINR(0) };

  // Kept mounted while payments exist, so a form can still show its "voided" message
  // after the last entry goes; the card hides itself when every form inside is empty.
  const showCorrections = isAdmin && (!isCancelled || payments.length > 0);

  return (
    <>
      <PageHeader
        back={{ href: "/orders", label: t("title") }}
        title={order.orderNo}
        actions={
          <>
            <OrderStageBadge stage={stage} label={t(`stage.${stage}`)} className="h-8 px-3 text-sm" />
            {next && (
              <a href={next.href} className={buttonVariants({ size: "lg" })}>
                <next.icon aria-hidden />
                {next.label}
              </a>
            )}
          </>
        }
      >
        <Link href={`/customers/${order.customer.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
          #{order.customer.id} {order.customer.name}
        </Link>{" "}
        · {formatPhone(order.customer.phone)} · {t("openedOn")} {formatDate(fromDbDate(order.openedOn))}
        {order.siteAddress && <div>{order.siteAddress}</div>}
      </PageHeader>

      {/* "Just done" banners close themselves; the ones describing the order's state stay. */}
      {saved === "created" && <FlashNotice tone="success">{t("createdOrder")}</FlashNotice>}
      {isCancelled && (
        <Notice tone="info">
          {t("cancelledBy", {
            name: order.cancelledBy?.fullName ?? "—",
            date: order.cancelledAt ? formatDateTime(order.cancelledAt) : "",
            reason: order.cancelReason ?? "",
          })}
        </Notice>
      )}
      {savedReceipt && (
        <FlashNotice key={savedReceipt.id} tone="success" action={<PrintLinks doc="receipt" id={savedReceipt.id} />}>
          {tp(saved === "refund" ? "savedRefund" : "savedPayment", { no: savedReceipt.receiptNo })}
        </FlashNotice>
      )}
      {saved === "discount" && <FlashNotice tone="success">{ti("discountSaved")}</FlashNotice>}
      {order.status === "CLOSED" && liveInvoice && (
        <Notice tone="info" data-testid="closed-notice">
          {ti("closedWith", { total: formatINR(toPaise(liveInvoice.total)) })}
        </Notice>
      )}
      {allReturned && <Notice tone="success">{tr("allReturned")}</Notice>}
      {/* Kept after the order settles, so "Return recorded" survives the last return. */}
      {!isCancelled && can(me.role, "return.create") && (
        <ReturnDialog
          requestId={randomUUID()}
          orderId={order.id}
          orderNo={order.orderNo}
          lines={returnable}
          canBackdate={can(me.role, "date.backdate")}
          today={businessToday()}
          total={formatINR(statement?.total ?? 0)}
        />
      )}

      {!isCancelled && (
        <>
          <OrderProgress steps={steps} />
          <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
            <StatTile
              compact
              testId="tile-pieces"
              tone={piecesOut > 0 ? "violet" : "muted"}
              icon={Package}
              label={t("piecesOutTile")}
              value={String(piecesOut)}
              detail={t("piecesTileDetail", { total: piecesTotal, back: piecesTotal - piecesOut })}
            />
            <StatTile
              compact
              testId="tile-bill"
              tone="muted"
              icon={ReceiptText}
              label={liveInvoice ? tp("billed") : t("rentSoFarTile")}
              value={formatINR(due)}
              detail={liveInvoice ? undefined : statement ? ti("statementAsOf", { date: formatDate(statement.today) }) : undefined}
            />
            <StatTile
              compact
              testId="tile-received"
              tone={money.received > 0 ? "green" : "muted"}
              icon={Wallet}
              label={tp("received")}
              value={formatINR(money.received)}
              detail={
                money.refunded > 0 ? t("refundedDetail", { amount: formatINR(money.refunded) }) : t("receivedTileDetail", { count: activePayments.length })
              }
            />
            <StatTile compact testId="tile-balance" tone={balanceTile.tone} icon={balanceTile.icon} label={balanceTile.label} value={balanceTile.value} />
          </div>
        </>
      )}

      {/* Open: goods on the left, money on the right. Closed or cancelled: nothing more
          goes out or comes back, so the money gets the full width. */}
      <div className={cn("grid items-start gap-5", isOpen ? "lg:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)]" : "lg:grid-cols-2")}>
        {/* Left: the goods — what is out, bringing it back, the charges, adding more. */}
        {!isCancelled && (
          <div className="grid min-w-0 gap-5">
            {canInvoice && statement && <FinalizeForm orderId={order.id} total={formatINR(statement.total)} />}

            {isOpen && <Card>
              <CardHeader>
                <CardTitle>{t("itemsOutTitle")}</CardTitle>
                {piecesOut > 0 && <CardDescription>{t("piecesOut", { count: piecesOut })}</CardDescription>}
              </CardHeader>
              <CardContent>
                {out.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("nothingOut")}</p>
                ) : (
                  <ul className="divide-y rounded-lg border text-sm" data-testid="items-out">
                    {out.map((l) => {
                      const a = accrued.get(l.id);
                      return (
                        <li key={l.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-3">
                          <span className="font-medium">
                            {name(l.product)}
                            {l.unit && <span className="ml-1.5 font-normal text-muted-foreground">{l.unit.serialNo}</span>}
                          </span>
                          <span className="justify-self-end">
                            <Pill tone="violet">
                              {t("outstanding")}: <b className="font-semibold tabular-nums">{l.quantity - l.qtyReturned}</b>
                            </Pill>
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {t("issuedOn")} {formatDate(l.issueDate)} · {t("perDay", { rate: formatINR(toPaise(l.dailyRate)) })}
                            {l.qtyReturned > 0 && (
                              <>
                                {" "}
                                · {t("returned")} {l.qtyReturned}/{l.quantity}
                              </>
                            )}
                          </span>
                          {a && (
                            <span className="text-right text-xs text-muted-foreground tabular-nums">
                              {tr("days", { count: a.daysSoFar })} · <b className="text-sm font-semibold text-foreground">{formatINR(a.accrued)}</b>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>}

            {statement && (
              <BillBreakdown
                statement={statement}
                final={liveInvoice ? { total: toPaise(liveInvoice.total), discount: toPaise(liveInvoice.discountAmount) } : undefined}
              />
            )}

            {canIssue && (
              <IssueForm
                requestId={randomUUID()}
                orderId={order.id}
                products={products}
                canBackdate={can(me.role, "date.backdate")}
                today={businessToday()}
                minDate={fromDbDate(order.openedOn)}
              />
            )}
          </div>
        )}

        {/* Right: the money — what is owed, what came in, and taking more. */}
        <div className={cn("grid min-w-0 gap-5", isCancelled && "contents")}>
          {(!isCancelled || payments.length > 0) && (
            <MoneyCard
              orderId={order.id}
              statement={statement}
              liveInvoice={liveInvoice}
              payments={payments}
              received={money.received}
              refunded={money.refunded}
              balance={balance}
              canPrint={can(me.role, "statement.print")}
            />
          )}
          {(canPay || canRefund) && (
            <div className="grid min-w-0 gap-5">
              {canPay && <PaymentForm orderId={order.id} requestId={randomUUID()} isAdvance={!liveInvoice} due={liveInvoice ? formatINR(balance) : null} />}
              {canRefund && <RefundForm orderId={order.id} requestId={randomUUID()} excess={formatINR(-balance)} />}
            </div>
          )}
        </div>
      </div>

      <div className="mt-5">
        <OrderHistory order={order} trail={trail} />
      </div>

      {showCorrections && (
        <Card className="mt-5 has-[[data-slot=card-content]:empty]:hidden" data-testid="corrections">
          <CardHeader>
            <CardTitle>{t("correctionsTitle")}</CardTitle>
            <CardDescription>{t("correctionsHint")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-x-8 gap-y-6 md:grid-cols-2">
            {!isCancelled && <VoidReturnForm orderId={order.id} returns={voidableReturns} />}
            {liveInvoice && can(me.role, "invoice.discount") && <DiscountForm billId={liveInvoice.id} />}
            <VoidPaymentForm orderId={order.id} payments={voidablePayments} />
            {isOpen && <VoidLineForm orderId={order.id} lines={voidable.map((l) => ({ id: l.id, label: lineLabel(l) }))} />}
            {isOpen && can(me.role, "record.cancel") && <CancelOrderForm orderId={order.id} />}
          </CardContent>
        </Card>
      )}
    </>
  );
}
