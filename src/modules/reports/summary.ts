/**
 * Summaries behind the report KPIs and charts. Pure: each one reads the report
 * tables it is given, so a KPI and its table can never disagree.
 */
import { addDays } from "@/lib/dates";
import { days } from "@/modules/billing/engine";
import type { Range } from "./filters";
import { col, sumColumns, type Cell, type ReportTable, type Row } from "./table";

const num = (v: Cell | undefined): number => Number(v ?? 0) || 0;
const sum = (rows: Row[], key: string): number => rows.reduce((s, r) => s + num(r[key]), 0);

export const MODES = ["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"] as const;
export type FinancialBucket = { key: string; CASH: number; UPI: number; BANK_TRANSFER: number; CHEQUE: number };

/** Every day in the range, ISO. */
function dayKeys(r: Range): string[] {
  const out: string[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Every calendar month in the range, "YYYY-MM". */
function monthKeys(r: Range): string[] {
  const out: string[] = [];
  let y = Number(r.from.slice(0, 4));
  let m = Number(r.from.slice(5, 7));
  const endY = Number(r.to.slice(0, 4));
  const endM = Number(r.to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/**
 * Money in by mode per bucket (gross: refunds are not drawn), with the KPIs.
 * One bucket per day when the range is 31 days or fewer, else per month. Every
 * bucket in the range is present, zeros included.
 */
export function financialSummary(collections: ReportTable, charges: ReportTable, range: Range) {
  const received = num(collections.totals?.moneyIn);
  const refunded = num(collections.totals?.refunds);
  const unit: "day" | "month" = days(range.from, range.to) <= 31 ? "day" : "month";
  const keys = unit === "day" ? dayKeys(range) : monthKeys(range);
  const buckets: FinancialBucket[] = keys.map((key) => ({ key, CASH: 0, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const r of collections.rows) {
    const key = unit === "day" ? String(r.date) : String(r.date).slice(0, 7);
    const b = byKey.get(key);
    if (!b) continue;
    for (const m of MODES) b[m] += num(r[m]);
  }
  return { charged: num(charges.totals?.total), received, refunded, net: received - refunded, unit, buckets };
}

export const RENTAL_STATUSES = ["active", "partially_returned", "payment_due", "completed"] as const;

/** Orders opened in the period, not counting cancelled ones, and their status. */
export function rentalsSummary(rentals: ReportTable) {
  const counted = rentals.rows.filter((r) => r.status !== "cancelled");
  const byStatus: Record<(typeof RENTAL_STATUSES)[number], number> = { active: 0, partially_returned: 0, payment_due: 0, completed: 0 };
  for (const r of counted) {
    const status = String(r.status);
    if (Object.prototype.hasOwnProperty.call(byStatus, status)) byStatus[status as keyof typeof byStatus]++;
  }
  return { opened: counted.length, issued: sum(counted, "issued"), out: sum(counted, "out"), completed: byStatus.completed, byStatus };
}

/**
 * What is owed, from the balances table. Returned orders are those with every
 * piece back; their dues are ageing buckets by days since the last return.
 */
export function outstandingSummary(balances: ReportTable) {
  const ageing = { d7: 0, d30: 0, d60: 0, older: 0 };
  let returnedDue = 0;
  let openDue = 0;
  let refundDue = 0;
  for (const r of balances.rows) {
    const due = num(r.due);
    refundDue += num(r.refund);
    if (r.returned !== 1) {
      openDue += due;
      continue;
    }
    returnedDue += due;
    if (due > 0 && typeof r.ageDays === "number") {
      if (r.ageDays <= 7) ageing.d7 += due;
      else if (r.ageDays <= 30) ageing.d30 += due;
      else if (r.ageDays <= 60) ageing.d60 += due;
      else ageing.older += due;
    }
  }
  return { total: returnedDue + openDue, returnedDue, openDue, refundDue, ageing };
}

/**
 * The Customers table: the balances rows grouped by customer. Owes only
 * what is owed; excess on one order is never set against another's dues.
 */
export function byCustomer(balances: ReportTable): ReportTable {
  type Acc = { customerId: number; name: Cell; phone: Cell; orders: number; billedDue: number; openDue: number; refund: number };
  const map = new Map<number, Acc>();
  for (const r of balances.rows) {
    const id = num(r.customerId);
    const c = map.get(id) ?? { customerId: id, name: r.customer ?? null, phone: r.phone ?? null, orders: 0, billedDue: 0, openDue: 0, refund: 0 };
    c.orders++;
    if (r.returned === 1) c.billedDue += num(r.due);
    else c.openDue += num(r.due);
    c.refund += num(r.refund);
    map.set(id, c);
  }
  const rows: Row[] = [...map.values()].map((c) => ({ ...c, totalDue: c.billedDue + c.openDue }));
  rows.sort((a, b) => num(b.totalDue) - num(a.totalDue) || num(b.refund) - num(a.refund) || String(a.name).localeCompare(String(b.name)));
  return {
    columns: [col("name"), col("phone"), col("orders", "int"), col("billedDue", "money"), col("openDue", "money"), col("totalDue", "money"), col("refund", "money")],
    rows,
    totals: sumColumns(rows, ["orders", "billedDue", "openDue", "totalDue", "refund"], { name: "total" }),
  };
}

export const TOP_PRODUCTS = 6;

/**
 * Revenue by product for the Products tab: the four charges figures, and the
 * top products by rent plus damage before discounts, the rest as one "Others" bar.
 */
export function productsSummary(revenue: ReportTable) {
  const items = revenue.rows
    .filter((r) => r.product !== "discounts_line")
    .map((r) => ({ name: String(r.product), amount: num(r.total) }));
  const top: { name: string | null; amount: number }[] = items.slice(0, TOP_PRODUCTS);
  const others = items.slice(TOP_PRODUCTS).reduce((s, x) => s + x.amount, 0);
  if (others > 0) top.push({ name: null, amount: others });
  return {
    rent: num(revenue.totals?.rent),
    damage: num(revenue.totals?.damage),
    discounts: num(revenue.totals?.discount),
    charged: num(revenue.totals?.total),
    top,
  };
}
