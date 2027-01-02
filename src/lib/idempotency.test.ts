import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { customerSchema } from "@/modules/customers/schema";
import { createCustomer } from "@/modules/customers/service";
import { newProductSchema } from "@/modules/inventory/schema";
import { adjustQuantity } from "@/modules/inventory/service";
import { createOrder, issueItems, type Actor } from "@/modules/orders/service";
import { moneySchema } from "@/modules/payments/schema";
import { recordPayment, recordRefund } from "@/modules/payments/service";
import { createCategory, createProduct } from "@/modules/products/service";
import { returnEntrySchema } from "@/modules/returns/schema";
import { recordReturn } from "@/modules/returns/service";
import { makeUser, resetDb } from "../../tests/db";

let admin: Actor;
let customerId: number;
let productId: number;
let orderId: number;

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const money = (amount: string) => moneySchema.parse({ orderId, amount, mode: "CASH" });
const lines = () => [{ productId, quantity: 2 }];
const newOrder = (requestId?: string) =>
  createOrder(admin, { customerId, siteAddress: null, notes: null, date: null, lines: lines() }, requestId);
const out = async () => (await db.product.findUniqueOrThrow({ where: { id: productId } })).qtyOut;

beforeEach(async () => {
  await resetDb();
  await db.settings.create({ data: { id: 1, businessName: "Test" } });
  admin = { id: (await makeUser({ role: "ADMIN" })).id, role: "ADMIN" };
  customerId = (await createCustomer(admin, customerSchema.parse({ name: "Ravi", phone: "9847012345" }))).id;
  const cat = await createCategory(admin, { name: "Equipment", nameMl: null });
  productId = (await createProduct(admin, newProductSchema.parse({ categoryId: cat.id, name: "Prop", tracking: "QUANTITY", dailyRate: "8", openingQty: 50 }))).id;
  orderId = (await newOrder()).id;
});

describe("one request key, one write", () => {
  it("a repeated payment returns the first receipt", async () => {
    const key = randomUUID();
    const a = await recordPayment(admin, money("500"), key);
    const b = await recordPayment(admin, money("500"), key);
    expect(b.id).toBe(a.id);
    expect(await db.payment.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "PAYMENT_CREATE" } })).toBe(1);
  });

  it("two submits at the same moment still write once", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([recordPayment(admin, money("500"), key), recordPayment(admin, money("500"), key)]);
    expect(a.id).toBe(b.id);
    expect(await db.payment.count()).toBe(1);
  });

  it("the same entry under a new key is a second, intended payment", async () => {
    await recordPayment(admin, money("500"), randomUUID());
    await recordPayment(admin, money("500"), randomUUID());
    expect(await db.payment.count()).toBe(2);
  });

  it("refuses a used key with different data instead of dropping the change", async () => {
    const key = randomUUID();
    await recordPayment(admin, money("500"), key);
    expect(await code(recordPayment(admin, money("700"), key))).toBe("request.alreadySaved");
    expect(await code(recordRefund(admin, money("500"), key))).toBe("request.alreadySaved");
    expect(await db.payment.count()).toBe(1);
  });

  it("a refused write leaves the key free for the corrected retry", async () => {
    const key = randomUUID();
    expect(await code(recordRefund(admin, money("10"), key))).toBe("payments.refundNeedsInvoice");
    await recordPayment(admin, money("10"), key);
    expect(await db.payment.count()).toBe(1);
  });

  it("creates one order and issues its stock once", async () => {
    const key = randomUUID();
    const a = await newOrder(key);
    expect((await newOrder(key)).id).toBe(a.id);
    expect(await db.rentalOrder.count()).toBe(2); // the one from beforeEach, and this one
    expect(await out()).toBe(4);
  });

  it("issues added items once", async () => {
    const key = randomUUID();
    const input = { orderId, date: null, notes: null, lines: lines() };
    const [a, b] = await Promise.all([issueItems(admin, input, key), issueItems(admin, input, key)]);
    expect(a.id).toBe(b.id);
    expect(await out()).toBe(4);
  });

  it("records a partial return once", async () => {
    const line = await db.issueLine.findFirstOrThrow({ where: { orderId } });
    const key = randomUUID();
    const input = { orderId, date: null, notes: null, entries: [returnEntrySchema.parse({ issueLineId: line.id, good: 1 })] };
    const a = await recordReturn(admin, input, key);
    expect((await recordReturn(admin, input, key)).id).toBe(a.id);
    expect(await db.return.count()).toBe(1);
    expect(await out()).toBe(1);
  });

  it("applies a stock adjustment once", async () => {
    const key = randomUUID();
    const input = { productId, type: "PURCHASE" as const, quantity: 5 };
    await adjustQuantity(admin, input, key);
    await adjustQuantity(admin, input, key);
    expect((await db.product.findUniqueOrThrow({ where: { id: productId } })).qtyOwned).toBe(55);
  });
});
