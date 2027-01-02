import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, businessToday, isIsoDate, monthStart, toDbDate } from "@/lib/dates";
import { makeUser, resetDb } from "../../../tests/db";
import { createCustomer } from "@/modules/customers/service";
import { customerSchema } from "@/modules/customers/schema";
import { newProductSchema } from "@/modules/inventory/schema";
import { createCategory, createProduct } from "@/modules/products/service";
import { cancelOrder, createOrder, voidIssueLine, type Actor } from "@/modules/orders/service";
import { cancelInvoice } from "@/modules/invoices/service";
import { returnEntrySchema } from "@/modules/returns/schema";
import { recordReturn } from "@/modules/returns/service";
import { moneySchema } from "@/modules/payments/schema";
import { recordPayment, recordRefund, voidPayment } from "@/modules/payments/service";
import { balancesFor, summarizeBalances } from "@/modules/payments/queries";
import { dashboard, longRentals, monthToDate, monthsBack, overdueOrderCount, revenueByItem } from "./dashboard";
import { parseRange, runReport } from "./queries";
import { financialSummary, outstandingSummary, productsSummary, rentalsSummary } from "./summary";

const today = businessToday();
let admin: Actor;
let ravi: number;
let anu: number;
let props: { id: number };
let gen: { id: number };

const order = (customerId: number, daysAgo: number, lines: Parameters<typeof createOrder>[1]["lines"]) =>
  createOrder(admin, { customerId, siteAddress: null, notes: null, date: addDays(today, -daysAgo), lines });
/** An order entered by mistake: its line voided, then the order cancelled. */
async function cancelledOrder(customerId: number, daysAgo: number) {
  const o = await order(customerId, daysAgo, [{ productId: props.id, quantity: 1 }]);
  const line = await db.issueLine.findFirstOrThrow({ where: { orderId: o.id } });
  await voidIssueLine(admin, { lineId: line.id, reason: "entered by mistake" });
  await cancelOrder(admin, { orderId: o.id, reason: "entered by mistake" });
  return o;
}
const pay = (orderId: number, amount: string, mode = "CASH") => recordPayment(admin, moneySchema.parse({ orderId, amount, mode, reference: mode === "CHEQUE" ? "1" : undefined }));

beforeEach(async () => {
  await resetDb();
  await db.settings.create({ data: { id: 1, businessName: "Test" } });
  admin = { id: (await makeUser({ role: "ADMIN", fullName: "Boss" })).id, role: "ADMIN" };
  ravi = (await createCustomer(admin, customerSchema.parse({ name: "Ravi", phone: "9847012345" }))).id;
  anu = (await createCustomer(admin, customerSchema.parse({ name: "Anu", phone: "9847099999" }))).id;
  const cat = await createCategory(admin, { name: "Equipment", nameMl: null });
  props = await createProduct(admin, newProductSchema.parse({ categoryId: cat.id, name: "Prop", tracking: "QUANTITY", dailyRate: "8", openingQty: 50 }));
  gen = await createProduct(admin, newProductSchema.parse({ categoryId: cat.id, name: "Generator", tracking: "SERIALISED", dailyRate: "1500", serials: "G1\nG2" }));
});

describe("longRentals", () => {
  it("flags items out for the threshold or more (issue day = day 1), oldest first", async () => {
    await order(ravi, 29, [{ productId: props.id, quantity: 4 }]); // day 30 today → flagged
    await order(anu, 28, [{ productId: props.id, quantity: 2 }]); // day 29 → not yet
    const units = await db.productUnit.findMany({ where: { productId: gen.id }, orderBy: { id: "asc" } });
    await order(anu, 45, [{ productId: gen.id, unitIds: [units[0].id] }]); // day 46
    const long = await longRentals(today, 30);
    expect(long.map((l) => [l.customer.name, l.product.name, l.serialNo, l.qty, l.days])).toEqual([
      ["Anu", "Generator", "G1", 1, 46],
      ["Ravi", "Prop", null, 4, 30],
    ]);
    expect(long[1].accrued).toBe(4 * 800 * 30);
  });

  it("only counts what is still out", async () => {
    const o = await order(ravi, 40, [{ productId: props.id, quantity: 10 }]);
    const line = await db.issueLine.findFirstOrThrow({ where: { orderId: o.id } });
    await recordReturn(admin, { orderId: o.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: line.id, good: 7 })] });
    expect((await longRentals(today, 30)).map((l) => l.qty)).toEqual([3]);
  });
});

describe("dashboard", () => {
  it("sums items out, today's collections and what is owed; the threshold comes from Settings", async () => {
    const o1 = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    const l1 = await db.issueLine.findFirstOrThrow({ where: { orderId: o1.id } });
    await recordReturn(admin, { orderId: o1.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: l1.id, good: 10 })] });
    await pay(o1.id, "150", "UPI");
    const o2 = await order(anu, 34, [{ productId: props.id, quantity: 3 }]); // open, day 35
    await pay(o2.id, "100");

    let d = await dashboard(today);
    expect([d.piecesOut, d.openOrders, d.longRentals.length, d.threshold]).toEqual([3, 1, 1, 30]);
    expect([d.today.received, d.today.refunded, d.today.net, d.today.count]).toEqual([25000, 0, 25000, 2]);
    expect([d.billedDue, d.customersOwing, d.creditHeld]).toEqual([25000, 1, 0]);
    expect(d.openSoFar).toBe(3 * 800 * 35 - 10000);
    // 52 pieces owned (50 props + 2 generators); the 3 props out on day 35 count as out too long.
    expect(d.stock).toEqual({ owned: 52, available: 49, onRent: 0, tooLong: 3, repair: 0 });
    expect(d.months.map((m) => m.month)).toEqual([5, 4, 3, 2, 1, 0].map((n) => monthsBack(today, n).slice(0, 7)));
    expect(d.months[5].net).toBe(25000);
    expect(d.recentRentals.map((r) => [r.order.orderNo, r.customer.name, r.state, r.issueDate, r.returnDate])).toEqual([
      [o1.orderNo, "Ravi", "returned", addDays(today, -9), addDays(today, -5)],
      [o2.orderNo, "Anu", "tooLong", addDays(today, -34), null],
    ]);
    expect(d.overdueOrders).toBe(1);
    expect(d.today.invoices).toEqual({ count: 1, billed: 40000 }); // 10 × ₹8 × 5 days

    await db.settings.update({ where: { id: 1 }, data: { longRentalDays: 40 } });
    d = await dashboard(today);
    expect([d.threshold, d.longRentals.length]).toEqual([40, 0]);
    expect(d.stock).toMatchObject({ onRent: 3, tooLong: 0 });
    expect(d.recentRentals[1].state).toBe("out");
  });

  it("active rentals count only open orders with something on them", async () => {
    await order(ravi, 2, [{ productId: props.id, quantity: 2 }]);
    const empty = await order(anu, 1, [{ productId: props.id, quantity: 1 }]);
    const line = await db.issueLine.findFirstOrThrow({ where: { orderId: empty.id } });
    await voidIssueLine(admin, { lineId: line.id, reason: "entered by mistake" }); // still OPEN, but nothing on it
    await cancelledOrder(anu, 0);
    const d = await dashboard(today);
    expect([d.openOrders, d.piecesOut]).toEqual([1, 2]);
  });

  it("collected per month: last 6 months, refunds off, voided and older money left out", async () => {
    const o = await order(ravi, 0, [{ productId: props.id, quantity: 1 }]);
    // Payments are never backdated by the app (and can't be edited), so older ones are inserted as they would have been entered then.
    const old = (receiptNo: string, date: string, amount: string) =>
      db.payment.create({
        data: { receiptNo, orderId: o.id, customerId: ravi, type: "ADVANCE", mode: "CASH", amount, paymentDate: toDbDate(date), receivedById: admin.id, customerName: "Ravi", customerPhone: "9000000000", paidToDate: amount },
      });
    await old("OLD-1", monthsBack(today, 2), "300");
    await old("OLD-2", addDays(monthsBack(today, 5), -1), "200"); // just before the 6-month window
    const p3 = await pay(o.id, "50");
    const line = await db.issueLine.findFirstOrThrow({ where: { orderId: o.id } });
    await recordReturn(admin, { orderId: o.id, date: today, notes: null, entries: [returnEntrySchema.parse({ issueLineId: line.id, good: 1 })] });
    await voidPayment(admin, { paymentId: p3.id, reason: "wrong" });
    await recordRefund(admin, moneySchema.parse({ orderId: o.id, amount: "20", mode: "CASH" }));
    const d = await dashboard(today);
    expect(d.months.map((m) => m.net)).toEqual([0, 0, 0, 30000, 0, -2000]);
  });
});

describe("revenueByItem", () => {
  it("bills rent + damage per item from ISSUED invoices; top 4 by amount, the rest in Others", async () => {
    const cat = await createCategory(admin, { name: "Extra", nameMl: null });
    for (let i = 1; i <= 5; i++) {
      const p = await createProduct(admin, newProductSchema.parse({ categoryId: cat.id, name: `P${i}`, tracking: "QUANTITY", dailyRate: "10", openingQty: 10 }));
      const o = await order(ravi, 1, [{ productId: p.id, quantity: i }]); // i pieces, 2 days (issue day + today) → ₹20 × i
      const line = await db.issueLine.findFirstOrThrow({ where: { orderId: o.id } });
      await recordReturn(admin, { orderId: o.id, date: today, notes: null, entries: [returnEntrySchema.parse({ issueLineId: line.id, good: i })] });
    }
    const r = await revenueByItem(today, 6);
    expect(r.items.map((x) => [x.name, x.amount])).toEqual([
      ["P5", 10000],
      ["P4", 8000],
      ["P3", 6000],
      ["P2", 4000],
    ]);
    expect([r.others, r.total, r.discount]).toEqual([2000, 30000, 0]);
  });
});

describe("monthToDate", () => {
  it("net collected this month vs the same number of days last month", async () => {
    const o = await order(ravi, 0, [{ productId: props.id, quantity: 1 }]);
    await db.payment.create({
      data: { receiptNo: "MTD-OLD", orderId: o.id, customerId: ravi, type: "ADVANCE", mode: "CASH", amount: "100", paymentDate: toDbDate(monthsBack(today, 1)), receivedById: admin.id, customerName: "Ravi", customerPhone: "9000000000", paidToDate: "100" },
    });
    await pay(o.id, "300");
    const m = await monthToDate(today);
    // Last month's first day is always inside the comparison window, so ₹100 is the baseline.
    expect(m).toEqual({ current: 30000, previous: 10000, changePct: 200 });
  });
});

describe("overdueOrderCount", () => {
  it("counts open orders with an overdue line, not lines", async () => {
    const units = await db.productUnit.findMany({ where: { productId: gen.id }, orderBy: { id: "asc" } });
    // One order, two overdue lines (props + a generator), and a second order: 3 lines, 2 orders.
    await order(ravi, 40, [
      { productId: props.id, quantity: 2 },
      { productId: gen.id, unitIds: [units[0].id] },
    ]);
    await order(anu, 40, [{ productId: props.id, quantity: 3 }]);
    expect(await overdueOrderCount(today, 30)).toBe(2);
  });
});

describe("reports", () => {
  const range = { from: addDays(today, -30), to: today };

  it("inventory: owned, out, repair, available and utilisation, with totals", async () => {
    await order(ravi, 1, [{ productId: props.id, quantity: 10 }]);
    const r = await runReport("inventory", range, today);
    expect(r.rows.map((x) => [x.product, x.owned, x.out, x.available, x.utilisation])).toEqual([
      ["Generator", 2, 0, 2, 0],
      ["Prop", 50, 10, 40, 20],
    ]);
    expect(r.totals).toMatchObject({ owned: 52, out: 10, available: 42 });
  });

  it("balances: what each order owes, its refund due, status and ageing; returned orders first", async () => {
    const o1 = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    const l1 = await db.issueLine.findFirstOrThrow({ where: { orderId: o1.id } });
    await pay(o1.id, "500");
    await recordReturn(admin, { orderId: o1.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: l1.id, good: 10 })] });
    await order(anu, 0, [{ productId: props.id, quantity: 2 }]); // ₹16 so far
    const r = await runReport("balances", null, today);
    expect(r.rows.map((x) => [x.customer, x.charges, x.paid, x.due, x.refund, x.returned, x.ageDays, x.status])).toEqual([
      ["Anu", 1600, 0, 1600, 0, 0, null, "active"],
      ["Ravi", 40000, 50000, 0, 10000, 1, null, "payment_due"],
    ]);
  });

  it("customers: one row per customer with a balance; open and returned dues kept apart, refunds never netted", async () => {
    const o1 = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    const l1 = await db.issueLine.findFirstOrThrow({ where: { orderId: o1.id } });
    await pay(o1.id, "500");
    await recordReturn(admin, { orderId: o1.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: l1.id, good: 10 })] });
    await order(anu, 0, [{ productId: props.id, quantity: 2 }]); // ₹16 so far
    const r = await runReport("customers", null, today);
    expect(r.rows.map((x) => [x.name, x.orders, x.billedDue, x.openDue, x.totalDue, x.refund])).toEqual([
      ["Anu", 1, 0, 1600, 1600, 0],
      ["Ravi", 1, 0, 0, 0, 10000],
    ]);
    expect(r.totals).toMatchObject({ orders: 2, billedDue: 0, openDue: 1600, totalDue: 1600, refund: 10000 });
  });

  it("balances and customers: cancelled orders are left out", async () => {
    await order(ravi, 9, [{ productId: props.id, quantity: 1 }]);
    await cancelledOrder(ravi, 0); // later than his real order, but cancelled
    const meera = (await createCustomer(admin, customerSchema.parse({ name: "Meera", phone: "9847055555" }))).id;
    await cancelledOrder(meera, 1); // her only order: not on the report at all
    const b = await runReport("balances", null, today);
    expect(b.rows.map((x) => [x.customer, x.due])).toEqual([["Ravi", 8000]]);
    const c = await runReport("customers", null, today);
    expect(c.rows.map((x) => [x.name, x.orders, x.openDue])).toEqual([["Ravi", 1, 8000]]);
    expect(c.totals).toMatchObject({ orders: 1, openDue: 8000 });
  });

  it("balances for a range: only the orders opened in it", async () => {
    await order(anu, 34, [{ productId: props.id, quantity: 3 }]);
    await order(ravi, 3, [{ productId: props.id, quantity: 1 }]);
    const r = await runReport("balances", { from: addDays(today, -10), to: today }, today);
    expect(r.rows.map((x) => x.customer)).toEqual(["Ravi"]);
  });

  it("balances: an order fully back whose charges were cancelled (not reissued) is due as returned, with no refund", async () => {
    const o = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    const line = await db.issueLine.findFirstOrThrow({ where: { orderId: o.id } });
    await recordReturn(admin, { orderId: o.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: line.id, good: 10 })] });
    const invoice = await db.invoice.findFirstOrThrow({ where: { orderId: o.id, status: "ISSUED" } });
    await cancelInvoice(admin, { invoiceId: invoice.id, reason: "entered wrong" });
    const r = await runReport("balances", null, today);
    expect(r.rows).toMatchObject([{ returned: 1, due: 40000, refund: 0, ageDays: 5 }]);
    expect(outstandingSummary(r)).toMatchObject({ returnedDue: 40000, openDue: 0, refundDue: 0 });
  });

  it("rentals: orders opened in the range only; cancelled ones are listed but not counted", async () => {
    await order(ravi, 40, [{ productId: props.id, quantity: 1 }]); // before the range
    await order(anu, 3, [{ productId: props.id, quantity: 6 }]);
    await cancelledOrder(ravi, 2);
    const r = await runReport("rentals", range, today);
    expect(r.rows.map((x) => [x.customer, x.issued, x.out, x.status])).toEqual([
      ["Ravi", 0, 0, "cancelled"],
      ["Anu", 6, 6, "active"],
    ]);
    expect(rentalsSummary(r)).toMatchObject({ opened: 1, issued: 6, out: 6, completed: 0, byStatus: { active: 1 } });
  });

  it("payments and collections: newest first, voided money is listed but never totalled; refunds come off the net", async () => {
    const o1 = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    const l1 = await db.issueLine.findFirstOrThrow({ where: { orderId: o1.id } });
    await pay(o1.id, "600");
    const wrong = await pay(o1.id, "50", "UPI");
    await voidPayment(admin, { paymentId: wrong.id, reason: "Duplicate" });
    await recordReturn(admin, { orderId: o1.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: l1.id, good: 10 })] });
    await recordRefund(admin, moneySchema.parse({ orderId: o1.id, amount: "200", mode: "CASH" }));

    const p = await runReport("payments", range, today);
    expect(p.rows.map((x) => [x.type, x.mode, x.in, x.outAmt, x.status])).toEqual([
      ["refund", "cash", null, 20000, "active"],
      ["advance", "upi", null, null, "voided"],
      ["advance", "cash", 60000, null, "active"],
    ]);
    expect(p.totals).toMatchObject({ in: 60000, outAmt: 20000 });

    const c = await runReport("collections", range, today);
    expect(c.rows).toEqual([{ date: today, CASH: 60000, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0, moneyIn: 60000, refunds: 20000, net: 40000 }]);
  });
});

describe("reconciliation", () => {
  // One scenario, one range, figures worked out by hand (spec section 5). Expected values are not to be changed to pass.
  it("every equality between the report tables, KPIs and the dashboard holds", async () => {
    // A: Ravi, 10 props issued 9 days ago, ₹150 advance by UPI, all back 5 days ago (₹400), then a ₹50 discount re-issued today.
    const a = await order(ravi, 9, [{ productId: props.id, quantity: 10 }]);
    await pay(a.id, "150", "UPI");
    const aLine = await db.issueLine.findFirstOrThrow({ where: { orderId: a.id } });
    await recordReturn(admin, { orderId: a.id, date: addDays(today, -5), notes: null, entries: [returnEntrySchema.parse({ issueLineId: aLine.id, good: 10 })] });
    const aInvoice = await db.invoice.findFirstOrThrow({ where: { orderId: a.id, status: "ISSUED" } });
    await cancelInvoice(admin, { invoiceId: aInvoice.id, reason: "x", reissue: { amount: "50", reason: "x" } });

    // B: Anu, 3 props issued 34 days ago, still out, ₹100 advance in cash.
    const b = await order(anu, 34, [{ productId: props.id, quantity: 3 }]);
    await pay(b.id, "100");

    // C: Ravi, the generator G1 issued yesterday, ₹4000 advance; back today damaged (₹500), ₹200 refunded in cash.
    const units = await db.productUnit.findMany({ where: { productId: gen.id }, orderBy: { id: "asc" } });
    const c = await order(ravi, 1, [{ productId: gen.id, unitIds: [units[0].id] }]);
    await pay(c.id, "4000");
    const cLine = await db.issueLine.findFirstOrThrow({ where: { orderId: c.id } });
    await recordReturn(admin, {
      orderId: c.id,
      date: today,
      notes: null,
      entries: [returnEntrySchema.parse({ issueLineId: cLine.id, damaged: 1, damagedAmount: "500", damagedNote: "dent" })],
    });
    await recordRefund(admin, moneySchema.parse({ orderId: c.id, amount: "200", mode: "CASH" }));

    // D: Anu, 1 prop issued today, ₹8 advance, back good today.
    const d = await order(anu, 0, [{ productId: props.id, quantity: 1 }]);
    await pay(d.id, "8");
    const dLine = await db.issueLine.findFirstOrThrow({ where: { orderId: d.id } });
    await recordReturn(admin, { orderId: d.id, date: today, notes: null, entries: [returnEntrySchema.parse({ issueLineId: dLine.id, good: 1 })] });

    const range = { from: addDays(today, -40), to: today };
    const collections = await runReport("collections", range, today);
    const payments = await runReport("payments", range, today);
    const charges = await runReport("charges", range, today);
    const rentals = await runReport("rentals", range, today);
    const balances = await runReport("balances", null, today);
    const customers = await runReport("customers", null, today);
    const revenue = await runReport("revenue", range, today);

    // Financial
    const fin = financialSummary(collections, charges, range);
    expect(fin).toMatchObject({ charged: 385800, received: 425800, refunded: 20000, net: 405800 });
    expect(fin.net).toBe(fin.received - fin.refunded); // 1
    const modes = ["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"] as const;
    const bucketSum = (m: (typeof modes)[number]) => fin.buckets.reduce((s, x) => s + x[m], 0);
    expect(fin.buckets.reduce((s, x) => s + modes.reduce((t, m) => t + x[m], 0), 0)).toBe(fin.received); // 2
    for (const m of modes) expect(bucketSum(m)).toBe(Number(collections.totals?.[m])); // 2
    expect(collections.totals?.moneyIn).toBe(modes.reduce((s, m) => s + Number(collections.totals?.[m]), 0)); // 3
    expect(Number(collections.totals?.net)).toBe(Number(collections.totals?.moneyIn) - Number(collections.totals?.refunds)); // 3
    expect(collections.totals?.moneyIn).toBe(payments.totals?.in); // 3
    expect(collections.totals?.refunds).toBe(payments.totals?.outAmt); // 3
    const rent = Number(charges.totals?.rent);
    const damage = Number(charges.totals?.damage);
    const discount = Number(charges.totals?.discount);
    expect(charges.totals?.total).toBe(rent + damage - discount); // 4
    expect(charges.totals?.total).toBe(fin.charged); // 4

    // 5: the month preset equals the dashboard tile.
    const month = await runReport("collections", { from: monthStart(today), to: today }, today);
    expect(Number(month.totals?.net)).toBe((await monthToDate(today)).current);

    // Rentals
    const rent2 = rentalsSummary(rentals);
    expect(rent2).toMatchObject({ opened: 4, issued: 15, out: 3, completed: 1, byStatus: { active: 1, partially_returned: 0, payment_due: 2, completed: 1 } });
    expect(rent2.opened).toBe(Object.values(rent2.byStatus).reduce((s, n) => s + n, 0)); // 6
    expect(rent2.issued).toBe(rentals.totals?.issued); // 6
    expect(rent2.out).toBe(rentals.totals?.out); // 6
    expect(rent2.completed).toBe(rent2.byStatus.completed); // 6

    // Outstanding
    const out = outstandingSummary(balances);
    expect(out).toMatchObject({ total: 94000, returnedDue: 20000, openDue: 74000, refundDue: 30000, ageing: { d7: 20000, d30: 0, d60: 0, older: 0 } });
    expect(out.total).toBe(Number(balances.totals?.due)); // 7
    expect(out.refundDue).toBe(Number(balances.totals?.refund)); // 7
    expect(out.returnedDue + out.openDue).toBe(out.total); // 7
    expect(balances.rows.map((r) => r.orderId)).toEqual([b.id, a.id, c.id]);
    const customerTotals = customers.totals ?? {};
    expect(customers.rows.map((r) => [r.name, r.orders, r.billedDue, r.openDue, r.totalDue, r.refund])).toEqual([
      ["Anu", 1, 0, 74000, 74000, 0],
      ["Ravi", 2, 20000, 0, 20000, 30000],
    ]);
    expect(customerTotals).toMatchObject({ billedDue: out.returnedDue, openDue: out.openDue, totalDue: out.total, refund: out.refundDue }); // 8
    expect(out.ageing.d7 + out.ageing.d30 + out.ageing.d60 + out.ageing.older).toBe(out.returnedDue); // 9
    const allTime = summarizeBalances(await balancesFor({}, today));
    expect([out.returnedDue, out.refundDue]).toEqual([allTime.billedDue, allTime.creditHeld]); // 10

    // Products
    const prod = productsSummary(revenue);
    expect(prod).toMatchObject({ rent: 340800, damage: 50000, discounts: 5000, charged: 385800 });
    expect(revenue.rows.map((r) => [r.product, r.pieces, r.total])).toEqual([
      ["Generator", 1, 350000],
      ["Prop", 11, 40800],
      ["discounts_line", null, -5000],
    ]);
    expect(prod.rent + prod.damage - prod.discounts).toBe(prod.charged); // 11
    expect(revenue.rows.reduce((s, r) => s + Number(r.total), 0)).toBe(prod.charged); // 11
    expect(prod.charged).toBe(fin.charged); // 11
    expect(revenue.totals).toMatchObject({ rent: Number(charges.totals?.rent), damage: Number(charges.totals?.damage), discount: Number(charges.totals?.discount) }); // 12
    expect(prod.top.reduce((s, x) => s + x.amount, 0)).toBe(prod.rent + prod.damage); // 13
    expect(prod.top).toEqual([
      { name: "Generator", amount: 350000 },
      { name: "Prop", amount: 40800 },
    ]);
  });
});

describe("parseRange", () => {
  it("defaults to this month so far and never goes past today or beyond a year", () => {
    expect(parseRange({}, "2026-11-07", isIsoDate)).toEqual({ from: "2026-11-01", to: "2026-11-07" });
    expect(parseRange({ from: "2026-11-05", to: "2026-11-03" }, "2026-11-07", isIsoDate)).toEqual({ from: "2026-11-03", to: "2026-11-03" });
    expect(parseRange({ from: "2026-10-01", to: "2027-01-01" }, "2026-11-07", isIsoDate)).toEqual({ from: "2026-10-01", to: "2026-11-07" });
    expect(parseRange({ from: "2020-01-01" }, "2026-11-07", isIsoDate)).toEqual({ from: "2025-11-07", to: "2026-11-07" });
    expect(parseRange({ from: "garbage", to: ["x"] }, "2026-11-07", isIsoDate)).toEqual({ from: "2026-11-01", to: "2026-11-07" });
  });
});
