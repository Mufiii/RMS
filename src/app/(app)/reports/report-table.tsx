import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FileDown } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SlipNo } from "@/components/slip-no";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { rangeParams, tabOf, SHOW_LIMIT, type Period, type Range, type ReportName } from "@/modules/reports/filters";
import { presenter } from "@/modules/reports/present";
import type { Cell, Column, ColumnKind, ReportTable, Row } from "@/modules/reports/table";

/** Screens show the first SHOW_LIMIT rows of these; revenue and stock show every row. */
const LIMITED: ReadonlySet<ReportName> = new Set<ReportName>(["collections", "charges", "payments", "rentals", "balances", "customers"]);
const NUMERIC: ReadonlySet<ColumnKind> = new Set(["int", "money", "pct"]);
const WRAPS: ReadonlySet<string> = new Set(["customer", "name", "product", "category"]);

/** The CSV download for a report, with the same period the screen shows. */
export function exportHref(name: ReportName, period: Period, range: Range | null): string {
  if (name === "inventory") return "/api/reports/inventory";
  const qs = new URLSearchParams(rangeParams(tabOf(name), period, range)).toString();
  return `/api/reports/${name}${qs ? `?${qs}` : ""}`;
}

/** A value as text. Money in rupees, dates DD-MM-YYYY; text goes through the presenter (enum codes translated). */
function display(kind: ColumnKind, v: Cell): string {
  if (v === null || v === undefined || v === "") return "—";
  if (kind === "money") return formatINR(Number(v));
  if (kind === "date") return formatDate(String(v));
  if (kind === "pct") return `${Number(v).toFixed(1)}%`;
  return String(v);
}

/** What the presenter hands back: header and cell text in the user's language. */
type Presenter = Awaited<ReturnType<typeof presenter>>;

const LINK = "font-medium underline-offset-4 hover:underline";

/** The cell's content: a link to the order, customer, receipt or product when the row carries its id. */
function cell(c: Column, r: Row, name: ReportName, p: Presenter): ReactNode {
  const text = display(c.kind, c.kind === "text" ? p.text(c.key, r[c.key] ?? null) : (r[c.key] ?? null));
  if (c.key === "order" && text !== "—") {
    if (r.orderId == null) return <SlipNo>{text}</SlipNo>;
    return (
      <Link href={`/orders/${r.orderId}`} className={LINK}>
        <SlipNo>{text}</SlipNo>
      </Link>
    );
  }
  if (c.key === "receipt" && text !== "—") {
    if (r.paymentId == null) return text;
    return (
      <Link href={`/print/receipt/${r.paymentId}`} target="_blank" rel="noreferrer" className={LINK}>
        <SlipNo muted={r.status === "voided"}>{text}</SlipNo>
      </Link>
    );
  }
  if ((c.key === "customer" || c.key === "name") && r.customerId != null && text !== "—") {
    return (
      <Link href={`/customers/${r.customerId}`} className={LINK}>
        {text}
      </Link>
    );
  }
  if (name === "inventory" && c.key === "product" && r.productId != null) {
    return (
      <Link href={`/products/${r.productId}`} className={LINK}>
        {text}
      </Link>
    );
  }
  return text;
}

/**
 * One report as a table card: title, hint, CSV download, then the rows with a
 * totals line. Totals and the count cover every row; the screen shows the
 * first SHOW_LIMIT of the limited reports.
 */
export async function ReportCard({ name, table, csv }: { name: ReportName; table: ReportTable; csv: string }) {
  const t = await getTranslations("reports");
  const p = await presenter();
  const limited = LIMITED.has(name) && table.rows.length > SHOW_LIMIT;
  const rows = limited ? table.rows.slice(0, SHOW_LIMIT) : table.rows;
  const title = t(`table.${name}`);
  const empty = name === "balances" || name === "customers" ? t("emptyBalances") : name === "inventory" ? t("emptyStock") : t("empty");

  return (
    <Card className="min-w-0 gap-0 py-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base font-medium">{title}</h2>
          <p className="text-sm text-muted-foreground">{t(`hint.${name}`)}</p>
        </div>
        <a
          href={csv}
          className={buttonVariants({ variant: "outline", size: "sm" })}
          data-testid={`csv-${name}`}
          aria-label={t("csvLabel", { title })}
        >
          <FileDown aria-hidden />
          {t("csv")}
        </a>
      </div>
      {table.rows.length === 0 ? (
        <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <Table className="border-t" data-testid={`report-${name}`}>
          <TableHeader>
            <TableRow>
              {table.columns.map((c) => (
                <TableHead key={c.key} className={cn(NUMERIC.has(c.kind) && "text-right")}>
                  {p.header(c.key)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i} className={cn((r.status === "voided" || r.status === "cancelled") && "text-muted-foreground line-through")}>
                {table.columns.map((c) => (
                  <TableCell
                    key={c.key}
                    className={cn(NUMERIC.has(c.kind) && "text-right tabular-nums", WRAPS.has(c.key) && "min-w-36 whitespace-normal")}
                  >
                    {cell(c, r, name, p)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          {table.totals && (
            <TableFooter>
              <TableRow data-testid={`report-totals-${name}`}>
                {table.columns.map((c) => {
                  const v = table.totals![c.key];
                  return (
                    <TableCell key={c.key} className={cn(NUMERIC.has(c.kind) && "text-right tabular-nums")}>
                      {v === undefined || v === null ? "" : display(c.kind, p.text(c.key, v, true))}
                    </TableCell>
                  );
                })}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      )}
      <p className="border-t px-5 py-3 text-xs text-muted-foreground">
        {limited ? t("shown", { shown: SHOW_LIMIT, total: table.rows.length }) : t("rows", { count: table.rows.length })}
      </p>
    </Card>
  );
}

/** A chart in a card. With `emptyText` (nothing to draw) the card says so instead of drawing. */
export async function ChartCard({
  title,
  description,
  emptyText,
  children,
}: {
  title: string;
  description?: string;
  emptyText?: string;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0" data-testid="report-chart">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {emptyText ? <p className="grid h-56 place-items-center text-center text-sm text-muted-foreground">{emptyText}</p> : children}
      </CardContent>
    </Card>
  );
}

