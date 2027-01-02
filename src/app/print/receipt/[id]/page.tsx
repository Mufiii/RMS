import { notFound } from "next/navigation";
import ml from "@/i18n/messages/ml.json";
import { formatDate, formatTime, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { requirePagePermission } from "@/modules/auth/session";
import { getPayment } from "@/modules/payments/queries";
import { Due, Row, Slip } from "../../slip";

export const metadata = { title: "Receipt" };

/** Payment receipt (RCP/…) or refund voucher (RFD/…). */
export default async function PrintReceipt({ params }: PageProps<"/print/receipt/[id]">) {
  await requirePagePermission("receipt.print");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const p = await getPayment(id);
  if (!p) notFound();
  const isRefund = p.type === "REFUND";
  const balance = p.balanceAfter === null ? null : toPaise(p.balanceAfter);

  return (
    <Slip
      title={isRefund ? "refundVoucher" : "receipt"}
      banner={p.status === "VOIDED" ? "voided" : null}
      // The stored snapshot, not the customer record: a reprint must match the original.
      party={{ name: p.customerName, phone: p.customerPhone, site: p.order.siteAddress }}
      left={[
        ["receiptNo", p.receiptNo],
        ["orderNo", p.order.orderNo],
      ]}
      right={[
        ["date", formatDate(fromDbDate(p.paymentDate))],
        ["time", formatTime(p.createdAt)],
      ]}
    >
      <Row k="mode">
        {ml.payments.mode[p.mode]} · {ml.payments.type[p.type]}
      </Row>
      {p.reference && <Row k="reference">{p.reference}</Row>}
      {p.notes && <div className="muted">{p.notes}</div>}
      <Due k={isRefund ? "refunded" : "received"}>{formatINR(toPaise(p.amount))}</Due>
      {p.invoiceTotal !== null && <Row k="total">{formatINR(toPaise(p.invoiceTotal))}</Row>}
      <Row k="paidToDate">{formatINR(toPaise(p.paidToDate))}</Row>
      {balance !== null && <Row k={balance < 0 ? "excessPaid" : "balanceAfter"}>{formatINR(Math.abs(balance))}</Row>}
      <hr />
      <Row k="receivedBy">{p.receivedBy.fullName}</Row>
    </Slip>
  );
}
