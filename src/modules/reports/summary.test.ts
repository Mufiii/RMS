import { describe, expect, it } from "vitest";
import type { ReportTable, Row } from "./table";
import { byCustomer, financialSummary, outstandingSummary, productsSummary, rentalsSummary } from "./summary";

const table = (rows: Row[], totals?: Row): ReportTable => ({ columns: [], rows, totals });

describe("financialSummary", () => {
  const collections = table(
    [{ date: "2026-12-05", CASH: 100, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0, moneyIn: 100, refunds: 30, net: 70 }],
    { CASH: 100, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0, moneyIn: 100, refunds: 30, net: 70 },
  );
  const charges = table([], { total: 500 });

  it("KPIs: charged, received, refunded and the net", () => {
    const s = financialSummary(collections, charges, { from: "2026-12-01", to: "2026-12-31" });
    expect(s).toMatchObject({ charged: 500, received: 100, refunded: 30, net: 70 });
  });

  it("one bucket per day for 31 days, zeros included", () => {
    const s = financialSummary(collections, charges, { from: "2026-12-01", to: "2026-12-31" });
    expect(s.unit).toBe("day");
    expect(s.buckets).toHaveLength(31);
    expect(s.buckets.find((b) => b.key === "2026-12-05")).toMatchObject({ CASH: 100, UPI: 0 });
    expect(s.buckets.find((b) => b.key === "2026-12-01")).toMatchObject({ CASH: 0, UPI: 0, BANK_TRANSFER: 0, CHEQUE: 0 });
  });

  it("one bucket per calendar month for 32 days, zeros included", () => {
    const s = financialSummary(collections, charges, { from: "2026-12-01", to: "2027-01-01" });
    expect(s.unit).toBe("month");
    expect(s.buckets.map((b) => b.key)).toEqual(["2026-12", "2027-01"]);
    expect(s.buckets[0]).toMatchObject({ CASH: 100 });
    expect(s.buckets[1]).toMatchObject({ CASH: 0 });
  });

  it("months run across a year end", () => {
    const s = financialSummary(table([]), table([]), { from: "2026-11-15", to: "2027-02-10" });
    expect(s.buckets.map((b) => b.key)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("rentalsSummary", () => {
  it("counts every order not cancelled, and the four statuses", () => {
    const rentals = table([
      { status: "active", issued: 2, out: 2 },
      { status: "partially_returned", issued: 5, out: 1 },
      { status: "payment_due", issued: 3, out: 0 },
      { status: "completed", issued: 4, out: 0 },
      { status: "cancelled", issued: 0, out: 0 },
    ]);
    expect(rentalsSummary(rentals)).toEqual({
      opened: 4,
      issued: 14,
      out: 3,
      completed: 1,
      byStatus: { active: 1, partially_returned: 1, payment_due: 1, completed: 1 },
    });
  });
});

describe("outstandingSummary ageing", () => {
  it("buckets returned dues at 7, 30 and 60 days; a return today is age 0", () => {
    const returned = [0, 7, 8, 30, 31, 60, 61].map((ageDays) => ({ returned: 1, due: 100, refund: 0, ageDays }));
    const s = outstandingSummary(table(returned));
    expect(s.ageing).toEqual({ d7: 200, d30: 200, d60: 200, older: 100 });
    expect(s.returnedDue).toBe(700);
  });

  it("open dues and refunds stay out of the ageing", () => {
    const s = outstandingSummary(
      table([
        { returned: 1, due: 100, refund: 0, ageDays: 3 },
        { returned: 0, due: 50, refund: 20, ageDays: null },
        { returned: 0, due: 0, refund: 30, ageDays: null },
      ]),
    );
    expect(s).toMatchObject({ total: 150, returnedDue: 100, openDue: 50, refundDue: 50 });
    expect(s.ageing).toEqual({ d7: 100, d30: 0, d60: 0, older: 0 });
  });
});

describe("byCustomer", () => {
  const balances = table([
    { orderId: 1, customerId: 2, customer: "Bela", phone: "1", returned: 1, due: 300, refund: 0 },
    { orderId: 2, customerId: 2, customer: "Bela", phone: "1", returned: 0, due: 100, refund: 0 },
    { orderId: 3, customerId: 1, customer: "Anu", phone: "2", returned: 0, due: 500, refund: 0 },
    { orderId: 4, customerId: 3, customer: "Cyril", phone: "3", returned: 1, due: 0, refund: 900 },
  ]);

  it("one row per customer, most owed first, refunds kept apart", () => {
    const c = byCustomer(balances);
    expect(c.rows.map((r) => [r.name, r.orders, r.billedDue, r.openDue, r.totalDue, r.refund])).toEqual([
      ["Anu", 1, 0, 500, 500, 0],
      ["Bela", 2, 300, 100, 400, 0],
      ["Cyril", 1, 0, 0, 0, 900],
    ]);
    expect(c.totals).toMatchObject({ orders: 4, billedDue: 300, openDue: 600, totalDue: 900, refund: 900 });
  });
});

describe("productsSummary", () => {
  const product = (name: string, total: number): Row => ({ product: name, pieces: 1, rent: total, damage: 0, total });
  const revenue = table(
    [
      product("P1", 900),
      product("P2", 800),
      product("P3", 700),
      product("P4", 600),
      product("P5", 500),
      product("P6", 400),
      product("P7", 300),
      product("P8", 200),
      { product: "discounts_line", pieces: null, rent: null, damage: null, total: -200 },
    ],
    { product: "total", pieces: 8, rent: 4000, damage: 400, total: 4200, discount: 200 },
  );

  it("the four charges figures come from the totals", () => {
    expect(productsSummary(revenue)).toMatchObject({ rent: 4000, damage: 400, discounts: 200, charged: 4200 });
  });

  it("top six products, the rest as one Others bar; the discount line is not a product", () => {
    expect(productsSummary(revenue).top).toEqual([
      { name: "P1", amount: 900 },
      { name: "P2", amount: 800 },
      { name: "P3", amount: 700 },
      { name: "P4", amount: 600 },
      { name: "P5", amount: 500 },
      { name: "P6", amount: 400 },
      { name: null, amount: 500 },
    ]);
  });

  it("no Others bar when there are six products or fewer", () => {
    const small = table([product("A", 10), product("B", 5)], { product: "total", total: 15, rent: 15, damage: 0, discount: 0 });
    expect(productsSummary(small).top.map((x) => x.name)).toEqual(["A", "B"]);
  });
});
