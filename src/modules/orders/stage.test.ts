import { describe, expect, it } from "vitest";
import { orderStage } from "./stage";

describe("orderStage", () => {
  const open = { status: "OPEN" as const, balance: 0 };

  it("with equipment outstanding: active, then partially returned, whatever the money says", () => {
    expect(orderStage({ ...open, total: 10, out: 10 })).toBe("active");
    expect(orderStage({ ...open, total: 10, out: 7 })).toBe("partiallyReturned");
    expect(orderStage({ ...open, total: 10, out: 7, balance: -5_000 })).toBe("partiallyReturned");
  });

  it("an order with nothing on it is active, never completed", () => {
    expect(orderStage({ ...open, total: 0, out: 0 })).toBe("active");
    expect(orderStage({ ...open, total: 0, out: 0, balance: -5_000 })).toBe("active");
  });

  it("everything accounted for: completed only when the balance is settled", () => {
    const back = { status: "CLOSED" as const, total: 4, out: 0 };
    expect(orderStage({ ...back, balance: 25_000 })).toBe("paymentDue");
    expect(orderStage({ ...back, balance: -10_000 })).toBe("paymentDue"); // a refund is still owed
    expect(orderStage({ ...back, balance: 0 })).toBe("completed");
  });

  it("cancelled wins over everything", () => {
    expect(orderStage({ status: "CANCELLED", total: 3, out: 3, balance: 500 })).toBe("cancelled");
  });
});
