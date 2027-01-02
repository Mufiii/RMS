"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import { initialFormState } from "@/lib/form-state";
import { createInvoiceAction, discountAction } from "@/modules/invoices/actions";

/**
 * Charges finalize by themselves when the last item comes back. This is only for
 * an order that is fully returned but still open (recorded before that was so).
 */
export function FinalizeForm({ orderId, total }: { orderId: number; total: string }) {
  const t = useTranslations("invoices");
  const [state, action] = useActionState(createInvoiceAction, initialFormState);
  return (
    <Card id="settle" className="scroll-mt-24 ring-2 ring-(--dash-green)/35">
      <CardHeader>
        <CardTitle>{t("generateTitle")}</CardTitle>
        <CardDescription>{t("generateHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <FormMessage message={state.message} ok={state.ok} />
          <p className="text-sm">
            {t("total")}: <b className="tabular-nums">{total}</b>
          </p>
          <SubmitButton className="justify-self-start">{t("generate")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

/** Admin discount on finalized charges, in the corrections card. */
export function DiscountForm({ billId }: { billId: number }) {
  const t = useTranslations("invoices");
  const [state, action] = useActionState(discountAction, initialFormState);
  const err = state.fieldErrors ?? {};
  return (
    <section className="grid content-start gap-3">
      <header className="grid gap-1">
        <h3 className="text-sm font-semibold">{t("discountTitle")}</h3>
        <p className="text-[13px] text-muted-foreground">{t("discountHint")}</p>
      </header>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="invoiceId" value={billId} />
        <FormMessage message={state.message} ok={state.ok} />
        <Field label={t("discount")} name="discount" inputMode="decimal" pattern="\d{1,9}(\.\d{1,2})?" defaultValue={state.values?.discount} error={err.discount} />
        <Field label={t("discountReason")} name="reason" required minLength={3} maxLength={500} defaultValue={state.values?.reason} error={err.reason} />
        <SubmitButton variant="outline" className="justify-self-start">
          {t("applyDiscount")}
        </SubmitButton>
      </form>
    </section>
  );
}
