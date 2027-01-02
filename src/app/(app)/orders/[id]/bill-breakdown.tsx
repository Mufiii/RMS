import { getLocale, getTranslations } from "next-intl/server";
import { CircleAlert, CircleX } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Pill } from "@/components/stat-tile";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import type { Statement } from "@/modules/invoices/statement";

type Named = { name: string; nameMl: string | null };

/**
 * The bill worked out line by line, the way the shop writes it in the register:
 * every item still out and every returned batch as `qty × rate × days = rent`,
 * damage and loss charges under their batch, and the total so far.
 */
export async function BillBreakdown({ statement: s, final }: { statement: Statement; final?: { total: number; discount: number } }) {
  const t = await getTranslations("orders");
  const ti = await getTranslations("invoices");
  const tr = await getTranslations("returns");
  const ml = (await getLocale()) === "ml";
  const name = (p: Named, serial: string | null, qty: number) => `${ml && p.nameMl ? p.nameMl : p.name}${serial ? ` ${serial}` : ` × ${qty}`}`;
  const working = (qty: number, rate: number, days: number) => `${qty} × ${formatINR(rate)} × ${tr("days", { count: days })} = `;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("breakdownTitle")}</CardTitle>
        {!final && <CardDescription>{t("breakdownHint", { date: formatDate(s.today) })}</CardDescription>}
      </CardHeader>
      <CardContent className="grid gap-5 text-sm" data-testid="statement">
        {s.out.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{ti("stillOut")}</h3>
            <ul className="divide-y rounded-lg border">
              {s.out.map((o) => (
                <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-3 py-2.5">
                  <span className="font-medium">{name(o.product, o.serialNo, o.qtyOutstanding)}</span>
                  <span className="text-right whitespace-nowrap tabular-nums">
                    <span className="text-muted-foreground">{working(o.qtyOutstanding, o.ratePaise, o.daysSoFar)}</span>
                    <b className="font-semibold">{formatINR(o.accrued)}</b>
                  </span>
                  <span className="col-span-2 text-xs text-muted-foreground tabular-nums">{ti("since", { date: formatDate(o.issueDate) })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {s.returned.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{ti("returnedBatches")}</h3>
            <ul className="divide-y rounded-lg border">
              {s.returned.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-3 py-2.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{name(r.product, r.serialNo, r.quantity)}</span>
                    {r.condition === "DAMAGED" && (
                      <Pill tone="amber">
                        <CircleAlert aria-hidden />
                        {tr("condition.DAMAGED")}
                      </Pill>
                    )}
                    {r.condition === "LOST" && (
                      <Pill tone="red">
                        <CircleX aria-hidden />
                        {tr("condition.LOST")}
                      </Pill>
                    )}
                  </span>
                  <span className="text-right whitespace-nowrap tabular-nums">
                    <span className="text-muted-foreground">{working(r.quantity, r.ratePaise, r.days)}</span>
                    <b className="font-semibold">{formatINR(r.rent)}</b>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(r.issueDate)} → {formatDate(r.returnDate)}
                  </span>
                  {r.damage > 0 && (
                    <span className="text-right text-xs whitespace-nowrap tabular-nums">
                      <span className="text-muted-foreground">+ {r.condition === "LOST" ? t("breakdownLossCharge") : t("breakdownDamageCharge")} </span>
                      <b className="font-semibold">{formatINR(r.damage)}</b>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {final && final.discount > 0 && (
          <p className="flex items-baseline justify-between gap-4 tabular-nums">
            <span>{ti("discountLine")}</span>
            <span>− {formatINR(final.discount)}</span>
          </p>
        )}

        <p className="flex items-baseline justify-between gap-4 border-t pt-3 tabular-nums">
          <span className="font-semibold">{final ? ti("total") : ti("totalSoFar")}</span>
          <b className="text-base font-semibold">{formatINR(final ? final.total : s.total)}</b>
        </p>
      </CardContent>
    </Card>
  );
}
