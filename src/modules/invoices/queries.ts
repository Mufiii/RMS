import "server-only";
import { db } from "@/lib/db";

/** Finalized charges of an order (internal invoice rows), live and cancelled, newest first. */
export function orderInvoices(orderId: number) {
  return db.invoice.findMany({
    where: { orderId },
    orderBy: { id: "desc" },
    select: { id: true, status: true, total: true, rentTotal: true, damageTotal: true, discountAmount: true },
  });
}
