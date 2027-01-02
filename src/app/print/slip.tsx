import type { ReactNode } from "react";
import { Phone } from "lucide-react";
import ml from "@/i18n/messages/ml.json";
import { db } from "@/lib/db";
import { formatDate, fromDbDate } from "@/lib/dates";
import { formatINR, toPaise } from "@/lib/money";
import { formatPhone } from "@/modules/customers/phone";
import { PrintButton } from "./print-button";

export type PrintKey = keyof typeof ml.print;

/** Printed labels are Malayalam only, whatever the screen language (docs/01-requirements.md §8). */
export const label = (k: PrintKey) => ml.print[k];
export function L({ k }: { k: PrintKey }) {
  return <>{ml.print[k]}</>;
}

/** "2,500.00": an amount without the ₹ sign, for columns whose heading already carries it. */
export const plain = (paise: number) => formatINR(paise).replace("₹", "");

/** A product's printed name: Malayalam when the shop has entered one. */
export const itemName = (p: { name: string; nameMl: string | null }, serial: string | null, qty?: number) =>
  `${p.nameMl || p.name}${serial ? ` ${serial}` : ""}${qty && !serial ? ` × ${qty}` : ""}`;

/** Label/value row; long values wrap under a narrow roll width. */
export function Row({ k, children }: { k: PrintKey; children: ReactNode }) {
  return (
    <div className="row">
      <span className="label">
        <L k={k} />
      </span>
      <span className="value">{children}</span>
    </div>
  );
}

/** The items table: item, days, rate, amount. Children are <ItemRows> (and group heading rows). */
export function Items({ children }: { children: ReactNode }) {
  return (
    <table className="items">
      <thead>
        <tr>
          <th>
            <L k="item" />
          </th>
          <th className="days">
            <L k="days" />
          </th>
          <th>
            <L k="rate" />
          </th>
          <th>
            <L k="amountCol" />
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/**
 * One item: its figures, the dates underneath, and any damage/loss charge.
 * On 58 mm paper there is no room for the name beside the figures, so the
 * name is also rendered as its own row and CSS shows whichever one fits.
 */
export function ItemRows({
  name,
  days,
  rate,
  amount,
  dates,
  damage = 0,
  damageNote,
}: {
  name: string;
  days: number;
  rate: number;
  amount: number;
  dates: ReactNode;
  damage?: number;
  damageNote?: string | null;
}) {
  return (
    <>
      <tr className="name-row">
        <td colSpan={4} className="name">
          {name}
        </td>
      </tr>
      <tr className="figures">
        <td className="name">
          <span>{name}</span>
        </td>
        <td className="days">{days}</td>
        <td>
          {plain(rate)}
          <span className="per">
            {" "}
            <L k="perDay" />
          </span>
        </td>
        <td>{plain(amount)}</td>
      </tr>
      <tr className="sub">
        <td colSpan={4}>{dates}</td>
      </tr>
      {damage > 0 && (
        <tr className="sub">
          <td colSpan={3}>
            <L k="damage" />
            {damageNote && ` (${damageNote})`}
          </td>
          <td>{plain(damage)}</td>
        </tr>
      )}
    </>
  );
}

/** Black section tag, e.g. "പെയ്മെന്റ് വിവരങ്ങൾ". */
export function Section({ k }: { k: PrintKey }) {
  return (
    <div className="section">
      <L k={k} />
    </div>
  );
}

/** Right-aligned "label : amount" lines under the items; children are <Total> rows. */
export function Totals({ children }: { children: ReactNode }) {
  return <div className="totals">{children}</div>;
}
export function Total({ k, children }: { k: PrintKey; children: ReactNode }) {
  return (
    <>
      <span className="l">
        <L k={k} />
      </span>
      <span>:</span>
      <span className="v">{children}</span>
    </>
  );
}

/** The one figure the customer must not miss, white on black. */
export function Due({ k, children }: { k: PrintKey; children: ReactNode }) {
  return (
    <div className="due">
      <span>
        <L k={k} /> :
      </span>
      <span>{children}</span>
    </div>
  );
}

type PaymentRow = {
  id: number;
  type: string;
  mode: keyof typeof ml.payments.mode;
  status: string;
  paymentDate: Date;
  amount: { toString(): string };
};

/** "Payment details": every active payment and refund on the order, oldest first. */
export function Payments({ rows }: { rows: PaymentRow[] }) {
  const active = rows.filter((p) => p.status === "ACTIVE");
  if (active.length === 0) return null;
  return (
    <>
      <hr />
      <Section k="paymentDetails" />
      {active.map((p) => (
        <div key={p.id} className="row">
          <span>
            {formatDate(fromDbDate(p.paymentDate))} - {ml.payments.mode[p.mode]}
            {p.type === "REFUND" && ` (${ml.payments.type.REFUND})`}
          </span>
          <span className="value">
            {p.type === "REFUND" && "− "}
            {formatINR(toPaise(p.amount))}
          </span>
        </div>
      ))}
    </>
  );
}

export type SlipParty = {
  name: string;
  phone: string;
  address?: string | null;
  site?: string | null;
};
export type SlipMeta = [PrintKey, ReactNode][];

/** Big for a short name like "SKM", smaller as the name gets longer, so it stays on one or two lines. */
function nameSize(name: string) {
  if (name.length <= 5) return "3.6em";
  if (name.length <= 10) return "2.3em";
  if (name.length <= 22) return "1.55em";
  return "1.25em";
}

/**
 * A thermal-roll slip (docs/02-architecture.md §8): 80 mm paper (≈72 mm
 * printable) or 58 mm, single column, as long as the content. Every slip has
 * the same frame: shop header, black title bar, customer, numbers and dates,
 * then the document's own body, and the thank-you footer.
 */
export async function Slip({
  title,
  banner,
  party,
  left,
  right,
  children,
}: {
  title: PrintKey;
  banner?: PrintKey | null;
  party: SlipParty;
  /** Document numbers, left of the divider. */
  left: SlipMeta;
  /** Date and time, right of the divider. */
  right: SlipMeta;
  children: ReactNode;
}) {
  // Everything but the logo bytes, which the <img> fetches from /api/logo.
  const s = await db.settings.findUnique({
    where: { id: 1 },
    select: {
      businessName: true,
      businessNameMl: true,
      address: true,
      addressMl: true,
      phones: true,
      invoiceTerms: true,
      invoiceTermsMl: true,
      printPaperWidthMm: true,
      logoMime: true,
      logoUpdatedAt: true,
    },
  });
  const width = s?.printPaperWidthMm ?? 80;
  const narrow = width === 58;
  const content = narrow ? 48 : 72;
  const businessName = s?.businessName || "Sree Krishna Motors";
  const address = s?.address || s?.addressMl;
  const terms = s?.invoiceTermsMl || s?.invoiceTerms;
  const kv = (rows: SlipMeta) => (
    <div className="kv">
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="k">
            <L k={k} />
          </span>
          <span>:</span>
          <span className="v">{v}</span>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <style>{`
        @page { margin: 0; }
        html, body { background: #fff !important; color: #000 !important; }
        .slip { box-sizing: border-box; width: ${content}mm; margin: 0 auto; padding: 3mm 1.5mm 6mm; font-size: ${narrow ? 9 : 10.5}px; line-height: 1.35; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .slip .head { display: flex; align-items: center; gap: 2.5mm; }
        .slip .logo { flex: none; max-width: 28%; max-height: 20mm; filter: grayscale(1) contrast(1.4); }
        .slip .head .rule { align-self: stretch; border-left: 0.5mm solid #000; }
        .slip .biz { flex: 1; min-width: 0; text-align: center; }
        .slip h1 { margin: 0; font-weight: 900; line-height: 1.05; text-wrap: balance; overflow-wrap: anywhere; }
        .slip .addr { margin-top: 0.8mm; font-size: 0.84em; font-weight: 600; line-height: 1.25; text-wrap: balance; }
        .slip .tel { display: flex; justify-content: center; align-items: center; gap: 1mm; margin-top: 0.5mm; font-size: 1.25em; font-weight: 800; }
        .slip .tel svg { flex: none; width: 1em; height: 1em; }
        .slip hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
        .slip hr.solid { border-top: 0.4mm solid #000; }
        .slip .doc { width: fit-content; min-width: 62%; margin: 0 auto 2mm; padding: 0.6mm 4mm; border-radius: 1.6mm; background: #000; color: #fff; text-align: center; font-size: 1.55em; font-weight: 800; line-height: 1.35; }
        .slip .banner { text-align: center; font-weight: 800; border: 2px solid #000; margin: 0 0 2mm; padding: 0.5mm; }
        .slip .party { display: grid; grid-template-columns: auto auto 1fr; column-gap: 2mm; row-gap: 0.3mm; font-size: 1.06em; }
        .slip .party .k { font-weight: 600; }
        .slip .party .name { font-weight: 800; }
        .slip .meta { display: grid; grid-template-columns: 1fr auto; font-size: 0.82em; }
        .slip .meta > .kv + .kv { border-left: 0.4mm solid #000; padding-left: 1.5mm; margin-left: 1.5mm; }
        .slip.narrow .meta { grid-template-columns: 1fr; }
        .slip.narrow .meta > .kv + .kv { border-left: 0; padding-left: 0; margin-left: 0; }
        .slip .kv > div { display: flex; gap: 0.8mm; }
        .slip .kv .k { font-weight: 700; white-space: nowrap; }
        .slip .kv .v { overflow-wrap: anywhere; }
        .slip .items { width: 100%; border-collapse: collapse; border-bottom: 0.3mm solid #000; }
        .slip .items th { padding: 0 0 0.8mm 1.5mm; border-bottom: 0.3mm solid #000; font-weight: 800; text-align: right; white-space: nowrap; }
        .slip .items td { padding: 1.2mm 0 0 1.5mm; text-align: right; vertical-align: top; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .slip .items th:first-child, .slip .items td:first-child { padding-left: 0; text-align: left; }
        .slip .items th.days, .slip .items td.days { text-align: center; }
        .slip .items td.name { white-space: normal; overflow-wrap: anywhere; font-weight: 600; }
        .slip .items tr.sub td { padding-top: 0; font-size: 0.86em; color: #333; white-space: normal; font-variant-numeric: normal; }
        .slip .items tr.name-row { display: none; }
        .slip.narrow .items tr.name-row { display: table-row; }
        .slip.narrow .items tr.figures td { padding-top: 0; }
        .slip.narrow .items tr.figures td.name > span, .slip.narrow .items .per { display: none; }
        .slip .items tr.group td { padding-top: 1.6mm; font-weight: 800; }
        .slip .items tbody tr:last-child td { padding-bottom: 1.2mm; }
        .slip .totals { display: grid; grid-template-columns: 1fr auto auto; column-gap: 1.5mm; row-gap: 0.3mm; margin-top: 1.5mm; font-size: 1.1em; }
        .slip .totals .l { text-align: right; font-weight: 700; }
        .slip .totals .v { min-width: 18mm; text-align: right; font-variant-numeric: tabular-nums; }
        .slip .due { display: flex; justify-content: space-between; gap: 4mm; width: fit-content; min-width: 58%; margin: 1.5mm 0 0 auto; padding: 0.8mm 2.5mm; border-radius: 1.4mm; background: #000; color: #fff; font-size: 1.3em; font-weight: 800; font-variant-numeric: tabular-nums; }
        .slip .section { width: fit-content; margin-bottom: 1mm; padding: 0.3mm 2.5mm; border-radius: 1.2mm; background: #000; color: #fff; font-weight: 700; }
        .slip .row { display: flex; justify-content: space-between; gap: 2mm; }
        .slip .row .value { text-align: right; font-variant-numeric: tabular-nums; }
        .slip .muted { color: #333; }
        .slip .terms { font-size: 0.9em; white-space: pre-line; }
        .slip .thanks { text-align: center; font-size: 1.1em; font-weight: 800; font-style: italic; text-wrap: balance; }
        .slip .contact { text-align: center; font-size: 0.9em; font-weight: 600; }
        .no-print { margin: 12px auto; width: ${content}mm; display: flex; gap: 8px; }
        @media print { .no-print { display: none !important; } }
      `}</style>
      <div className="no-print">
        <PrintButton />
      </div>
      <main className={narrow ? "slip narrow" : "slip"}>
        <header className="head">
          {s?.logoMime && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- print slip: a plain img prints reliably; next/image adds nothing here */}
              <img className="logo" src={`/api/logo?v=${s.logoUpdatedAt?.getTime() ?? 0}`} alt="" />
              <span className="rule" />
            </>
          )}
          <div className="biz">
            <h1 style={{ fontSize: nameSize(businessName) }}>{businessName}</h1>
            {address && <div className="addr">{address}</div>}
            {s?.phones && (
              <div className="tel">
                <Phone fill="currentColor" strokeWidth={0} aria-hidden />
                {s.phones}
              </div>
            )}
          </div>
        </header>
        <hr />
        <div className="doc">
          <L k={title} />
        </div>
        {banner && (
          <div className="banner">
            <L k={banner} />
          </div>
        )}
        <div className="party">
          <span className="k">
            <L k="customer" />
          </span>
          <span>:</span>
          <span className="name">{party.name}</span>
          <span className="k">
            <L k="phone" />
          </span>
          <span>:</span>
          <span>{/^[6-9]\d{9}$/.test(party.phone) ? `+91 ${formatPhone(party.phone)}` : party.phone}</span>
          {party.address && (
            <>
              <span className="k">
                <L k="address" />
              </span>
              <span>:</span>
              <span>{party.address}</span>
            </>
          )}
          {party.site && (
            <>
              <span className="k">
                <L k="site" />
              </span>
              <span>:</span>
              <span>{party.site}</span>
            </>
          )}
        </div>
        <hr />
        <div className="meta">
          {kv(left)}
          {kv(right)}
        </div>
        <hr />
        {children}
        {terms && (
          <>
            <hr />
            <div className="terms muted">{terms}</div>
          </>
        )}
        <hr />
        <div className="thanks">{label("thanksFor").replace("{name}", s?.businessNameMl || businessName)}</div>
        {s?.phones && (
          <>
            <hr className="solid" />
            <div className="contact">
              <L k="contact" />: {s.phones}
            </div>
          </>
        )}
      </main>
    </>
  );
}
