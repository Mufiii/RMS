/**
 * An order's status, as staff see it. Derived from items and money, never
 * stored: the database only knows Open / Closed / Cancelled.
 *
 * PURE: no database, no clock.
 */
export type OrderStage = "active" | "partiallyReturned" | "paymentDue" | "completed" | "cancelled";

export function orderStage(o: {
  status: "OPEN" | "CLOSED" | "CANCELLED";
  /** Pieces issued on active lines, and how many of them are still out. */
  total: number;
  out: number;
  /** Positive: the customer owes; negative: the shop holds an excess. */
  balance: number;
}): OrderStage {
  if (o.status === "CANCELLED") return "cancelled";
  // Nothing on it yet (or every line voided): nothing is accounted for, so not completed.
  if (o.total === 0) return "active";
  if (o.out > 0) return o.out < o.total ? "partiallyReturned" : "active";
  // Everything is back. Money still owed either way (a refund too) isn't settled.
  return o.balance === 0 ? "completed" : "paymentDue";
}
