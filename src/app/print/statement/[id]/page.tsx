import { notFound } from "next/navigation";
import { businessToday, formatDate, formatTime } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { requirePagePermission } from "@/modules/auth/session";
import { buildStatement } from "@/modules/invoices/statement";
import { getOrder } from "@/modules/orders/queries";
import { orderPayments, sumPayments } from "@/modules/payments/queries";
import { Due, ItemRows, Items, L, Payments, Slip, Total, Totals, itemName } from "../../slip";

export const metadata = { title: "Statement" };

/** Running statement of an order up to today. The id is the order id. */
export default async function PrintStatement({ params }: PageProps<"/print/statement/[id]">) {
  await requirePagePermission("statement.print");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const order = await getOrder(id);
  if (!order) notFound();
  const today = businessToday();
  const s = buildStatement(order, today);
  const payments = await orderPayments(id);
  const money = sumPayments(payments);

  return (
    <Slip
      title="statement"
      party={{
        name: order.customer.name,
        phone: order.customer.phone,
        address: order.customer.address,
        site: order.siteAddress,
      }}
      left={[["orderNo", order.orderNo]]}
      right={[
        ["asOf", formatDate(today)],
        ["time", formatTime(new Date())],
      ]}
    >
      <Items>
        {s.out.length > 0 && (
          <>
            <tr className="group">
              <td colSpan={4}>
                <L k="stillOut" />
              </td>
            </tr>
            {s.out.map((o) => (
              <ItemRows
                key={o.id}
                name={itemName(o.product, o.serialNo, o.qtyOutstanding)}
                days={o.daysSoFar}
                rate={o.ratePaise}
                amount={o.accrued}
                dates={
                  <>
                    <L k="issued" /> {formatDate(o.issueDate)}
                  </>
                }
              />
            ))}
          </>
        )}
        {s.returned.length > 0 && (
          <>
            <tr className="group">
              <td colSpan={4}>
                <L k="returned" />
              </td>
            </tr>
            {s.returned.map((r) => (
              <ItemRows
                key={r.id}
                name={itemName(r.product, r.serialNo, r.quantity)}
                days={r.days}
                rate={r.ratePaise}
                amount={r.rent}
                dates={`${formatDate(r.issueDate)} → ${formatDate(r.returnDate)}`}
                damage={r.damage}
              />
            ))}
          </>
        )}
      </Items>
      <Totals>
        {s.damageTotal > 0 && (
          <>
            <Total k="rentSoFar">{formatINR(s.returnedRent + s.accruedRent)}</Total>
            <Total k="damage">{formatINR(s.damageTotal)}</Total>
          </>
        )}
        <Total k="total">{formatINR(s.total)}</Total>
        <Total k="paid">{formatINR(money.received)}</Total>
        {money.refunded > 0 && <Total k="refunded">{formatINR(money.refunded)}</Total>}
      </Totals>
      <Due k="balance">{formatINR(s.total - money.received + money.refunded)}</Due>
      <Payments rows={payments} />
    </Slip>
  );
}
