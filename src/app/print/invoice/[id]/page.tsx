import { notFound } from "next/navigation";
import { formatDate, formatTime, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { requirePagePermission } from "@/modules/auth/session";
import { getInvoice } from "@/modules/invoices/queries";
import { orderPayments, sumPayments } from "@/modules/payments/queries";
import { Due, ItemRows, Items, Payments, Slip, Total, Totals, itemName } from "../../slip";

export const metadata = { title: "Invoice" };

/** Final invoice ("customer bill") slip, rendered only from the stored snapshot so it reprints exactly as issued. */
export default async function PrintInvoice({ params }: PageProps<"/print/invoice/[id]">) {
  await requirePagePermission("invoice.create");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const inv = await getInvoice(id);
  if (!inv) notFound();
  const cancelled = inv.status === "CANCELLED";
  const payments = cancelled ? [] : await orderPayments(inv.order.id);
  const money = cancelled ? null : sumPayments(payments);
  const total = toPaise(inv.total);
  const discount = toPaise(inv.discountAmount);
  const damage = toPaise(inv.damageTotal);

  return (
    <Slip
      title="bill"
      banner={cancelled ? "cancelled" : null}
      party={{
        name: inv.customerName,
        phone: inv.customerPhone,
        address: inv.customerAddress,
        site: inv.siteAddress,
      }}
      left={[
        ["billNo", inv.invoiceNo],
        ["orderNo", inv.orderNo],
      ]}
      right={[
        ["date", formatDate(fromDbDate(inv.invoiceDate))],
        ["time", formatTime(inv.createdAt)],
      ]}
    >
      <Items>
        {inv.lines.map((l) => (
          <ItemRows
            key={l.id}
            name={itemName({ name: l.productName, nameMl: l.productNameMl }, l.serialNo, l.quantity)}
            days={l.days}
            rate={toPaise(l.dailyRate)}
            amount={toPaise(l.rentAmount)}
            dates={`${formatDate(fromDbDate(l.issueDate))} → ${formatDate(fromDbDate(l.returnDate))}`}
            damage={toPaise(l.damageAmount)}
            damageNote={l.damageNote}
          />
        ))}
      </Items>
      <Totals>
        {(damage > 0 || discount > 0) && <Total k="rent">{formatINR(toPaise(inv.rentTotal))}</Total>}
        {damage > 0 && <Total k="damage">{formatINR(damage)}</Total>}
        {discount > 0 && <Total k="discount">− {formatINR(discount)}</Total>}
        <Total k="total">{formatINR(total)}</Total>
        {money && (
          <>
            <Total k="paid">{formatINR(money.received)}</Total>
            {money.refunded > 0 && <Total k="refunded">{formatINR(money.refunded)}</Total>}
          </>
        )}
      </Totals>
      {money && <Due k="balance">{formatINR(total - money.received + money.refunded)}</Due>}
      <Payments rows={payments} />
    </Slip>
  );
}
