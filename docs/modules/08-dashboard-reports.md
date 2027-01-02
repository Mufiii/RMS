# Module: Dashboard & reports (Step 8)

Status: **released in v0.8.0** (2026-11-07).

Admin only. Staff have no dashboard and no reports: pages show the 403 page, and the CSV endpoint answers 403. Staff land on Orders.

## Dashboard `/dashboard`

Four summary tiles, three charts, then two tables.

| Tile | Figure | Sub-lines |
|---|---|---|
| **Total Rental Items** | Pieces owned | available · on rent; rent so far on open orders |
| **Active Rentals** | Open orders | orders with an overdue line (out at least the threshold); billed unpaid |
| **Today's Collection** | Money in − refunds today | invoices issued today and their billed total; refunds when any |
| **This Month's Collection** | Money in − refunds, month to date | % vs **the same number of days** of last month (shows "No last-month data" when last month had nothing) |

Tile sub-lines are kept to about three words each so they never wrap into long text.

| Chart | What |
|---|---|
| **Rental status** | Every piece owned: available, on rent, out too long (the threshold), under repair |
| **Money collected, last 6 months** | Net per month (money in − refunds), current month highlighted |
| **Revenue by item** | Rent + damage billed on **issued** invoices in the last 6 months, per product (snapshot name), top 4 + Others. **Before discounts**; the discount total is shown under it |

| Table | What |
|---|---|
| **Recent rentals** | Latest 6 issue lines: order, customer, item, from, to, state (out, part returned, returned, too long) |
| **Overdue rentals** | Items out for the threshold or more, **oldest first**: customer, item, out since, days out (issue day = day 1, as for rent), rent so far, and a Call link. Rentals have no due date, so age is the signal to follow up |

Revenue means money collected everywhere except the item chart, which can only be traced to invoices.

The **threshold** is `settings.long_rental_days` (default **30**, CHECK 1–365; confirmed with the client 2026-11-07). Its edit screen comes with Settings in Step 9.

## Reports `/reports`

Four tabs. Each shows KPIs (a label and a number), a chart where it helps, and tables with a totals line. Every table has a **Download CSV** button with the same rows the screen shows (all of them, not the first 100).

| Tab | Period applies to | KPIs | Chart | Tables |
|---|---|---|---|---|
| **Financial** (default) | money by `paymentDate`; charges by `invoiceDate` | Charged, Received, Refunded, Net collected | Money received, stacked by mode, per day (up to 31 days) or per month | Collections per day, Final charges, Payments and refunds |
| **Rentals** | orders by `openedOn` | Orders opened, Pieces issued, Pieces still out, Completed orders | Orders by status | Orders opened |
| **Outstanding** | orders by `openedOn` (default: all time) | Total outstanding, Due on returned orders, Due on open orders so far, Refunds due | Unpaid returned orders by days since the last return (0–7, 8–30, 31–60, 61+) | Orders with a balance, Customers with a balance |
| **Products** | charges by `invoiceDate` (stock is as of now) | Rent charged, Damage and loss charged, Discounts, Charged | Top 6 products by rent plus damage, the rest as "Others" | Charges by product, Stock per product |

Definitions:

- **Charged** = Σ final charges (ISSUED invoices) after discount. Rent + damage − discounts is the same figure on the Products tab.
- **Received** = Σ active advances and payments, any mode. **Refunded** = Σ active refunds, shown positive. **Net collected** = Received − Refunded, and can be negative. Voided payments are listed (struck through) but not counted.
- **Orders opened** and the rentals figures leave out cancelled orders. **Pieces still out** = issued − returned, now. **Received** per order is the money paid on any date, less refunds.
- **Outstanding** is as of today. An order is *returned* when every piece is back, whether or not its charges are final. Its due is the unpaid amount; an order still out counts its due as *open so far*. **Refunds due** is money the shop owes back, and only on orders whose charges are final: an extra advance on an open order is not a refund yet. Orders are never netted against each other: one order's excess never reduces another's due. The customers table lists only customers who have a balance.
- **Stock per product** lists every product, including inactive ones, for any date.

Period: a preset (Today, Yesterday, Last 7 days, This month, Last month, This financial year) or Custom dates, chosen from the **Period** picker below the tabs. Outstanding also offers All time. Financial, Rentals and Products cover at most one year; a typed start date earlier than that is cut, and the page says which dates it shows. Outstanding has no such limit.

Links keep the period: switching tab keeps it where the tab offers it, and a CSV link carries it. `/reports?r=…` still works: `collections` and `payments` open Financial, `rentals` opens Rentals, `customers` opens Outstanding, `inventory` opens Products. Without parameters the page opens Financial for this month.

Known behaviour: changing a discount, or voiding a return and recording it again, cancels the final charges and issues new ones dated that day, so the amount moves to the later period.

- **CSV:** UTF-8 with a BOM, so Excel shows ₹ and Malayalam correctly. Amounts are plain numbers (`1234.50`) and dates DD-MM-YYYY, with headers in the user's language. Text starting with `= + - @` gets a leading `'`, so a typed name can never run as a spreadsheet formula (CSV injection). Status, type and mode codes are translated; people's and products' names never are. File names carry the dates they cover.
- The figures come from one set of report tables, and the KPIs, charts and totals are summaries of those same tables, so they always agree. The money figures come from the same billing engine and balance queries as the order and customer pages.

## Database (migration `*_long_rental_days`)

`settings.long_rental_days INT NOT NULL DEFAULT 30`, `CHECK (long_rental_days BETWEEN 1 AND 365)`.

## Tests

- Vitest: CSV formatting, quoting, BOM, formula neutralising, Malayalam; date helpers; the long-rental boundary (day 30 flagged, day 29 not) and partial returns; dashboard sums and the Settings threshold.
- Vitest, reports: filter parsing and presets (`filters.test.ts`); day or month chart buckets, ageing boundaries and the top-six "Others" (`summary.test.ts`); each table's rows and totals, cancelled and voided rows, and a reconciliation scenario in which every KPI, chart and table on all four tabs agrees.
- Playwright (`views.spec.ts`): the Financial tab's payments (4 rows, the voided one struck through, ₹800 in and ₹100 out, net ₹700) and Charged matching on Products; the Outstanding and Rentals tabs with a custom date range; old `r=` links; no sideways scrolling at 375 px on any tab; CSV download (file name, BOM, headers, plain-number totals); staff locked out of pages and CSV.
- Manual check (dev server on the test database): every tab in English and Malayalam at 1440, 1024 and 375 px.
