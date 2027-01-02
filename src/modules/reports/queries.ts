import "server-only";
import type { PaymentMode } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { fromDbDate, toDbDate } from "@/lib/dates";
import { toPaise } from "@/lib/money";
import { days } from "@/modules/billing/engine";
import { orderStage } from "@/modules/orders/stage";
import { balancesFor, sumPayments } from "@/modules/payments/queries";
import type { Range, ReportName } from "./filters";
import { byCustomer } from "./summary";
import { col, sumColumns, type ReportTable, type Row } from "./table";

export { RANGED, REPORTS, parseRange } from "./filters";
export type { Range, ReportName } from "./filters";

const MODES: PaymentMode[] = ["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"];

/** A ranged report's dates; only the Outstanding snapshots take no range. */
function span(range: Range | null): Range {
  if (!range) throw new Error("This report needs a date range");
  return range;
}

/** "partiallyReturned" → "partially_returned", the key style of report values. */
const snake = (stage: string) => stage.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Stock per product right now: owned, out, in repair, available and how much of it is out. */
async function inventory(ml: boolean): Promise<ReportTable> {
  const products = await db.product.findMany({
    orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
    include: { category: { select: { name: true, nameMl: true } } },
  });
  const rows: Row[] = products.map((p) => ({
    productId: p.id,
    category: ml && p.category.nameMl ? p.category.nameMl : p.category.name,
    product: ml && p.nameMl ? p.nameMl : p.name,
    code: p.code,
    tracking: p.tracking === "SERIALISED" ? "serial" : "qty",
    active: p.isActive ? "yes" : "no",
    rate: toPaise(p.dailyRate),
    owned: p.qtyOwned,
    out: p.qtyOut,
    repair: p.qtyRepair,
    available: p.qtyOwned - p.qtyOut - p.qtyRepair,
    utilisation: p.qtyOwned > 0 ? (p.qtyOut / p.qtyOwned) * 100 : null,
  }));
  return {
    columns: [
      col("category"),
      col("product"),
      col("code"),
      col("tracking"),
      col("active"),
      col("rate", "money"),
      col("owned", "int"),
      col("out", "int"),
      col("repair", "int"),
      col("available", "int"),
      col("utilisation", "pct"),
    ],
    rows,
    totals: sumColumns(rows, ["owned", "out", "repair", "available"], { category: "total" }),
  };
}

/**
 * Every order with a balance, as the Outstanding tab lists them: the orders
 * opened in the range (all of them when `range` is null). Cancelled orders
 * are left out by `balancesFor`. Ageing counts days from the last return.
 */
async function balanceTable(range: Range | null, today: string): Promise<ReportTable> {
  const balances = await balancesFor(range ? { openedOn: { gte: toDbDate(range.from), lte: toDbDate(range.to) } } : {}, today);
  const ids = balances.map((b) => b.id);
  const [orders, lineSums, lastReturns, invoices] = await Promise.all([
    db.rentalOrder.findMany({ where: { id: { in: ids } }, select: { id: true, openedOn: true, customer: { select: { name: true, phone: true } } } }),
    db.issueLine.groupBy({ by: ["orderId"], where: { orderId: { in: ids }, status: "ACTIVE" }, _sum: { quantity: true, qtyReturned: true } }),
    db.return.groupBy({ by: ["orderId"], where: { orderId: { in: ids }, status: "ACTIVE" }, _max: { returnDate: true } }),
    db.invoice.findMany({ where: { orderId: { in: ids }, status: "ISSUED" }, select: { orderId: true, invoiceDate: true } }),
  ]);
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const piecesById = new Map(
    lineSums.map((g) => {
      const total = g._sum.quantity ?? 0;
      return [g.orderId, { total, out: total - (g._sum.qtyReturned ?? 0) }] as const;
    }),
  );
  const lastReturnById = new Map(lastReturns.map((g) => [g.orderId, g._max.returnDate ? fromDbDate(g._max.returnDate) : null]));
  const invoiceDateById = new Map(invoices.map((i) => [i.orderId, fromDbDate(i.invoiceDate)]));

  const rows: Row[] = [];
  for (const b of balances) {
    const o = orderById.get(b.id);
    if (!o) continue;
    const pieces = piecesById.get(b.id) ?? { total: 0, out: 0 };
    const stage = orderStage({ status: b.status, total: pieces.total, out: pieces.out, balance: b.balance });
    const returned = pieces.total > 0 && pieces.out === 0;
    const due = Math.max(b.balance, 0);
    const refund = b.invoice ? Math.max(-b.balance, 0) : 0;
    if (due === 0 && refund === 0) continue;
    let ageDays: number | null = null;
    if (returned && due > 0) {
      const since = lastReturnById.get(b.id) ?? invoiceDateById.get(b.id) ?? today;
      ageDays = since > today ? 0 : days(since, today) - 1;
    }
    rows.push({
      orderId: b.id,
      customerId: b.customerId,
      returned: returned ? 1 : 0,
      ageDays,
      order: b.orderNo,
      opened: fromDbDate(o.openedOn),
      customer: o.customer.name,
      phone: o.customer.phone,
      status: snake(stage),
      charges: b.due,
      paid: b.received - b.refunded,
      due,
      refund,
    });
  }
  rows.sort(
    (a, b) =>
      Number(b.due) - Number(a.due) ||
      Number(b.refund) - Number(a.refund) ||
      String(a.opened).localeCompare(String(b.opened)) ||
      Number(a.orderId) - Number(b.orderId),
  );
  return {
    columns: [
      col("order"),
      col("opened", "date"),
      col("customer"),
      col("phone"),
      col("status"),
      col("charges", "money"),
      col("paid", "money"),
      col("due", "money"),
      col("refund", "money"),
    ],
    rows,
    totals: sumColumns(rows, ["charges", "paid", "due", "refund"], { order: "total" }),
  };
}

/** Orders opened in the range, with what was issued, the final charges and the money received. */
async function rentals(r: Range, today: string): Promise<ReportTable> {
  const orders = await db.rentalOrder.findMany({
    where: { openedOn: { gte: toDbDate(r.from), lte: toDbDate(r.to) } },
    orderBy: [{ openedOn: "desc" }, { id: "desc" }],
    include: {
      customer: { select: { name: true, phone: true } },
      lines: { where: { status: "ACTIVE" }, select: { quantity: true, qtyReturned: true } },
      invoices: { where: { status: "ISSUED" }, select: { total: true } },
      payments: { select: { type: true, status: true, amount: true } },
    },
  });
  const balances = await balancesFor({ id: { in: orders.map((o) => o.id) } }, today);
  const owed = new Map(balances.map((b) => [b.id, b.balance]));
  const rows: Row[] = orders.map((o) => {
    const total = o.lines.reduce((s, l) => s + l.quantity, 0);
    const out = o.lines.reduce((s, l) => s + l.quantity - l.qtyReturned, 0);
    const stage = orderStage({ status: o.status, total, out, balance: owed.get(o.id) ?? 0 });
    const { received, refunded } = sumPayments(o.payments);
    const inv = o.invoices[0];
    return {
      orderId: o.id,
      customerId: o.customerId,
      order: o.orderNo,
      opened: fromDbDate(o.openedOn),
      customer: o.customer.name,
      phone: o.customer.phone,
      status: snake(stage),
      issued: total,
      out: o.status === "CANCELLED" ? 0 : out,
      invoiceTotal: inv ? toPaise(inv.total) : null,
      received: received - refunded,
    };
  });
  return {
    columns: [
      col("order"),
      col("opened", "date"),
      col("customer"),
      col("phone"),
      col("status"),
      col("issued", "int"),
      col("out", "int"),
      col("invoiceTotal", "money"),
      col("received", "money"),
    ],
    rows,
    totals: sumColumns(rows, ["issued", "out", "invoiceTotal", "received"], { order: "total" }),
  };
}

/** Every receipt and refund in the range, newest first. Voided ones are listed (status "voided") but not totalled. */
async function payments(r: Range): Promise<ReportTable> {
  const list = await db.payment.findMany({
    where: { paymentDate: { gte: toDbDate(r.from), lte: toDbDate(r.to) } },
    orderBy: [{ paymentDate: "desc" }, { id: "desc" }],
    include: {
      customer: { select: { name: true } },
      order: { select: { orderNo: true } },
      receivedBy: { select: { fullName: true } },
    },
  });
  const rows: Row[] = list.map((p) => {
    const amount = toPaise(p.amount);
    const live = p.status === "ACTIVE";
    return {
      paymentId: p.id,
      orderId: p.orderId,
      customerId: p.customerId,
      date: fromDbDate(p.paymentDate),
      receipt: p.receiptNo,
      type: p.type.toLowerCase(),
      mode: p.mode.toLowerCase(),
      customer: p.customer.name,
      order: p.order.orderNo,
      reference: p.reference,
      in: live && p.type !== "REFUND" ? amount : null,
      outAmt: live && p.type === "REFUND" ? amount : null,
      status: live ? "active" : "voided",
      by: p.receivedBy.fullName,
    };
  });
  return {
    columns: [
      col("date", "date"),
      col("receipt"),
      col("type"),
      col("mode"),
      col("customer"),
      col("order"),
      col("reference"),
      col("in", "money"),
      col("outAmt", "money"),
      col("status"),
      col("by"),
    ],
    rows,
    totals: sumColumns(rows, ["in", "outAmt"], { date: null, receipt: "total" }),
  };
}

/** Money in per day and mode, refunds out and the net. Days without any active money are skipped; newest first. */
async function collections(r: Range): Promise<ReportTable> {
  const list = await db.payment.findMany({
    where: { status: "ACTIVE", paymentDate: { gte: toDbDate(r.from), lte: toDbDate(r.to) } },
    select: { paymentDate: true, type: true, mode: true, amount: true },
  });
  const byDay = new Map<string, Row>();
  for (const p of list) {
    const day = fromDbDate(p.paymentDate);
    const row = byDay.get(day) ?? { date: day, CASH: 0, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0, moneyIn: 0, refunds: 0, net: 0 };
    const a = toPaise(p.amount);
    if (p.type === "REFUND") {
      row.refunds = Number(row.refunds) + a;
      row.net = Number(row.net) - a;
    } else {
      row[p.mode] = Number(row[p.mode]) + a;
      row.moneyIn = Number(row.moneyIn) + a;
      row.net = Number(row.net) + a;
    }
    byDay.set(day, row);
  }
  const rows = [...byDay.values()].sort((a, b) => (String(a.date) < String(b.date) ? 1 : -1));
  return {
    columns: [col("date", "date"), ...MODES.map((m) => col(m, "money")), col("moneyIn", "money"), col("refunds", "money"), col("net", "money")],
    rows,
    totals: sumColumns(rows, [...MODES, "moneyIn", "refunds", "net"], { date: null }),
  };
}

/** Final charges (ISSUED invoices) by the day they were charged. Newest first. */
async function charges(r: Range): Promise<ReportTable> {
  const list = await db.invoice.findMany({
    where: { status: "ISSUED", invoiceDate: { gte: toDbDate(r.from), lte: toDbDate(r.to) } },
    orderBy: [{ invoiceDate: "desc" }, { id: "desc" }],
    select: {
      id: true,
      orderId: true,
      orderNo: true,
      customerName: true,
      invoiceDate: true,
      rentTotal: true,
      damageTotal: true,
      discountAmount: true,
      total: true,
      order: { select: { customerId: true } },
    },
  });
  const rows: Row[] = list.map((i) => ({
    orderId: i.orderId,
    customerId: i.order.customerId,
    date: fromDbDate(i.invoiceDate),
    order: i.orderNo,
    customer: i.customerName,
    rent: toPaise(i.rentTotal),
    damage: toPaise(i.damageTotal),
    discount: toPaise(i.discountAmount),
    total: toPaise(i.total),
  }));
  return {
    columns: [col("date", "date"), col("order"), col("customer"), col("rent", "money"), col("damage", "money"), col("discount", "money"), col("total", "money")],
    rows,
    totals: sumColumns(rows, ["rent", "damage", "discount", "total"], { date: null, order: "total" }),
  };
}

/**
 * Charges by product, from the lines of final invoices charged in the range.
 * Grouped by the product name on the line. Discounts are a separate last row.
 */
async function revenue(r: Range, ml: boolean): Promise<ReportTable> {
  const invoices = await db.invoice.findMany({
    where: { status: "ISSUED", invoiceDate: { gte: toDbDate(r.from), lte: toDbDate(r.to) } },
    select: {
      discountAmount: true,
      lines: { select: { productName: true, productNameMl: true, quantity: true, rentAmount: true, damageAmount: true } },
    },
  });
  const byName = new Map<string, { product: string; pieces: number; rent: number; damage: number }>();
  let discount = 0;
  for (const inv of invoices) {
    discount += toPaise(inv.discountAmount);
    for (const l of inv.lines) {
      const g = byName.get(l.productName) ?? { product: ml && l.productNameMl ? l.productNameMl : l.productName, pieces: 0, rent: 0, damage: 0 };
      g.pieces += l.quantity;
      g.rent += toPaise(l.rentAmount);
      g.damage += toPaise(l.damageAmount);
      byName.set(l.productName, g);
    }
  }
  const rows: Row[] = [...byName.values()]
    .map((g) => ({ product: g.product, pieces: g.pieces, rent: g.rent, damage: g.damage, total: g.rent + g.damage }))
    .sort((a, b) => Number(b.total) - Number(a.total) || String(a.product).localeCompare(String(b.product)));
  const pieces = rows.reduce((s, x) => s + Number(x.pieces), 0);
  const rent = rows.reduce((s, x) => s + Number(x.rent), 0);
  const damage = rows.reduce((s, x) => s + Number(x.damage), 0);
  if (discount > 0) rows.push({ product: "discounts_line", pieces: null, rent: null, damage: null, total: -discount });
  return {
    columns: [col("product"), col("pieces", "int"), col("rent", "money"), col("damage", "money"), col("total", "money")],
    rows,
    totals: { product: "total", pieces, rent, damage, total: rent + damage - discount, discount },
  };
}

export async function runReport(name: ReportName, range: Range | null, today: string, ml = false): Promise<ReportTable> {
  switch (name) {
    case "collections":
      return collections(span(range));
    case "charges":
      return charges(span(range));
    case "payments":
      return payments(span(range));
    case "rentals":
      return rentals(span(range), today);
    case "revenue":
      return revenue(span(range), ml);
    case "balances":
      return balanceTable(range, today);
    case "customers":
      return byCustomer(await balanceTable(range, today));
    case "inventory":
      return inventory(ml);
  }
}
