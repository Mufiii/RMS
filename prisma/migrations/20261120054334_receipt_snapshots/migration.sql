-- Receipts become immutable snapshots (docs/modules/07-payments-receipts.md).
-- Each payment keeps the customer's name/phone, the invoice it was paid against,
-- the net paid on the order and the balance right after it, as they were at entry.

-- AlterTable (NOT NULL is set after the backfill below)
ALTER TABLE "payments" ADD COLUMN     "balance_after" DECIMAL(12,2),
ADD COLUMN     "customer_name" TEXT,
ADD COLUMN     "customer_phone" TEXT,
ADD COLUMN     "invoice_id" INTEGER,
ADD COLUMN     "invoice_no" TEXT,
ADD COLUMN     "invoice_total" DECIMAL(12,2),
ADD COLUMN     "paid_to_date" DECIMAL(12,2);

-- CreateIndex
CREATE INDEX "payments_invoice_id_idx" ON "payments"("invoice_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Backfill existing payments with the best reconstruction available.
-- payments_only_void forbids any other update, so it is off for this step only.
-- ---------------------------------------------------------------------------
ALTER TABLE "payments" DISABLE TRIGGER "payments_only_void";

-- Customer: the current row (the name/phone at entry time was never stored).
UPDATE "payments" p
SET "customer_name" = c."name", "customer_phone" = c."phone"
FROM "customers" c
WHERE c."id" = p."customer_id";

-- Invoice: the order's invoice that was live when the money was entered
-- (issued before it and not yet cancelled). An ADVANCE never has one.
WITH live AS (
  SELECT p."id" AS payment_id, i."id", i."invoice_no", i."total"
  FROM "payments" p
  CROSS JOIN LATERAL (
    SELECT inv."id", inv."invoice_no", inv."total"
    FROM "invoices" inv
    WHERE inv."order_id" = p."order_id"
      AND inv."created_at" <= p."created_at"
      AND (inv."cancelled_at" IS NULL OR inv."cancelled_at" > p."created_at")
    ORDER BY inv."id" DESC
    LIMIT 1
  ) i
  WHERE p."type" <> 'ADVANCE'
)
UPDATE "payments" p
SET "invoice_id" = live."id", "invoice_no" = live."invoice_no", "invoice_total" = live."total"
FROM live
WHERE live.payment_id = p."id";

-- Net paid right after each entry: signed sum of the order's entries up to and
-- including this one that were active at that moment (not yet voided).
UPDATE "payments" p
SET "paid_to_date" = (
  SELECT COALESCE(SUM(CASE WHEN q."type" = 'REFUND' THEN -q."amount" ELSE q."amount" END), 0)
  FROM "payments" q
  WHERE q."order_id" = p."order_id"
    AND q."id" <= p."id"
    AND (q."status" = 'ACTIVE' OR q."voided_at" > p."created_at")
);

UPDATE "payments"
SET "balance_after" = "invoice_total" - "paid_to_date"
WHERE "invoice_id" IS NOT NULL;

ALTER TABLE "payments" ENABLE TRIGGER "payments_only_void";

ALTER TABLE "payments" ALTER COLUMN "customer_name" SET NOT NULL,
ALTER COLUMN "customer_phone" SET NOT NULL,
ALTER COLUMN "paid_to_date" SET NOT NULL;

-- ---------------------------------------------------------------------------
-- Hand-written constraints (docs/03-database-design.md)
-- ---------------------------------------------------------------------------
-- The invoice snapshot is all or nothing, an ADVANCE has none, and the balance
-- is always invoice total − paid to date. (payments_only_void already keeps
-- every one of these columns unchanged after insert.)
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_snapshot"
  CHECK (
    ("invoice_id" IS NULL AND "invoice_no" IS NULL AND "invoice_total" IS NULL AND "balance_after" IS NULL)
    OR ("invoice_id" IS NOT NULL AND "invoice_no" IS NOT NULL AND "invoice_total" IS NOT NULL
        AND "balance_after" = "invoice_total" - "paid_to_date")
  );
ALTER TABLE "payments" ADD CONSTRAINT "payments_advance_no_invoice" CHECK ("type" <> 'ADVANCE' OR "invoice_id" IS NULL);
