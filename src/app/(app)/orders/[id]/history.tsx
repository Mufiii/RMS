import { getLocale, getTranslations } from "next-intl/server";
import { CircleAlert, CircleCheck, CircleX } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Pill, type Tone } from "@/components/stat-tile";
import { formatDate, formatDateTime, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { getOrder, orderAuditTrail } from "@/modules/orders/queries";

type Order = NonNullable<Awaited<ReturnType<typeof getOrder>>>;
type Trail = Awaited<ReturnType<typeof orderAuditTrail>>;
type Named = { name: string; nameMl: string | null };

const CONDITION: Record<string, { tone: Tone; icon: typeof CircleCheck }> = {
  GOOD: { tone: "green", icon: CircleCheck },
  DAMAGED: { tone: "amber", icon: CircleAlert },
  LOST: { tone: "red", icon: CircleX },
};

/** Activity codes that mention invoices, shown in the words the shop uses now. */
const ACTION_NAME: Record<string, string> = {
  INVOICE_CREATE: "CHARGES_FINALIZED",
  INVOICE_CANCEL: "CHARGES_REOPENED",
  INVOICE_DISCOUNT: "DISCOUNT",
};

function Backdated({ label }: { label: string }) {
  return <Pill tone="amber">{label}</Pill>;
}

/** Returns, issues and the activity log: the order's paper trail, oldest first. */
export async function OrderHistory({ order, trail }: { order: Order; trail: Trail }) {
  const t = await getTranslations("orders");
  const tr = await getTranslations("returns");
  const ml = (await getLocale()) === "ml";
  const name = (p: Named) => (ml && p.nameMl ? p.nameMl : p.name);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{tr("historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm" data-testid="returns-history">
          {order.returns.length === 0 && <p className="text-muted-foreground">{tr("noReturns")}</p>}
          {order.returns.map((r) => {
            const voided = r.status === "VOIDED";
            return (
              <section key={r.id} className={cn("grid gap-2 rounded-lg border px-3 py-2.5", voided && "bg-muted/40 text-muted-foreground")}>
                <h3 className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    #{r.id} · {tr("returnBy", { date: formatDate(fromDbDate(r.returnDate)), name: r.receivedBy.fullName })}
                  </span>
                  {r.isBackdated && <Backdated label={tr("backdated")} />}
                </h3>
                <ul className="grid gap-1.5">
                  {r.lines.map((l) => {
                    const c = CONDITION[l.condition] ?? CONDITION.GOOD!;
                    const Icon = c.icon;
                    return (
                      <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={cn("font-medium", voided && "line-through")}>
                            {name(l.issueLine.product)}
                            {l.issueLine.unit ? ` ${l.issueLine.unit.serialNo}` : ` × ${l.quantity}`}
                          </span>
                          <Pill tone={voided ? "muted" : c.tone}>
                            <Icon aria-hidden />
                            {tr(`condition.${l.condition}`)}
                          </Pill>
                          {l.damageNote && <span className="text-muted-foreground">“{l.damageNote}”</span>}
                        </span>
                        <span className={cn("text-right text-muted-foreground tabular-nums", voided && "line-through")}>
                          {tr("days", { count: l.days })} · {tr("rent", { amount: formatINR(toPaise(l.rentAmount)) })}
                          {toPaise(l.damageAmount) > 0 && <> · {tr("chargeAmount", { amount: formatINR(toPaise(l.damageAmount)) })}</>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {r.notes && <p className="text-muted-foreground">“{r.notes}”</p>}
                {voided && <p className="text-xs">{tr("voidedBy", { name: r.voidedBy?.fullName ?? "—", reason: r.voidReason ?? "" })}</p>}
              </section>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {order.issues.length === 0 && <p className="text-muted-foreground">{t("noIssues")}</p>}
          {order.issues.map((issue) => (
            <section key={issue.id} className="grid gap-2 rounded-lg border px-3 py-2.5">
              <h3 className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{t("issueBy", { date: formatDate(fromDbDate(issue.issueDate)), name: issue.issuedBy.fullName })}</span>
                {issue.isBackdated && <Backdated label={t("backdated")} />}
              </h3>
              {issue.notes && <p className="text-muted-foreground">“{issue.notes}”</p>}
              <ul className="grid gap-1.5">
                {issue.lines.map((l) => {
                  const voided = l.status === "VOIDED";
                  return (
                    <li key={l.id} className={cn(voided && "text-muted-foreground")}>
                      <span className={cn("flex flex-wrap justify-between gap-x-3", voided && "line-through")}>
                        <span className="font-medium">
                          {name(l.product)}
                          {l.unit ? ` ${l.unit.serialNo}` : ` × ${l.quantity}`}
                        </span>
                        <span className="text-muted-foreground tabular-nums">{t("perDay", { rate: formatINR(toPaise(l.dailyRate)) })}</span>
                      </span>
                      {voided && (
                        <div className="text-xs">
                          {t("voided")} — {t("voidedBy", { name: l.voidedBy?.fullName ?? "—", reason: l.voidReason ?? "" })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{t("changesTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {order.notes && <p className="rounded-lg bg-muted/60 px-3 py-2 whitespace-pre-line">{order.notes}</p>}
          <ol className="grid gap-1.5">
            {trail.map((a) => (
              <li key={String(a.id)} className="grid grid-cols-[9.5rem_1fr] gap-x-3 max-sm:grid-cols-1">
                <span className="text-muted-foreground tabular-nums">{formatDateTime(a.createdAt)}</span>
                <span>
                  <code className="rounded bg-muted px-1.5 py-px text-xs">{ACTION_NAME[a.action] ?? a.action}</code> · {a.actor?.fullName ?? "—"}
                  {a.reason && <span className="text-muted-foreground"> — “{a.reason}”</span>}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">{t("createdBy", { name: order.createdBy.fullName })}</p>
        </CardContent>
      </Card>
    </div>
  );
}
