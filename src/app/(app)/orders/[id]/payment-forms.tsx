"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useFlashMessage } from "@/components/flash";
import { Field, FormMessage, keepValues, SelectField, SubmitButton, useSuccessKey } from "@/components/form";
import { initialFormState, type FormState } from "@/lib/form-state";
import { recordPaymentAction, recordRefundAction, voidPaymentAction } from "@/modules/payments/actions";
import { PAYMENT_MODES } from "@/modules/payments/schema";

/**
 * React resets a form after every action, and a select would then fall back to
 * the value it first mounted with (e.g. Cash after a refused cheque). A new key
 * for every server response remounts the fields with the echoed values.
 */
function useResponseKey(state: FormState): number {
  const [seen, setSeen] = useState(state);
  const [key, setKey] = useState(0);
  if (seen !== state) {
    setSeen(state);
    setKey(key + 1);
  }
  return key;
}

function MoneyFields({ state }: { state: FormState }) {
  const t = useTranslations("payments");
  const err = state.fieldErrors ?? {};
  const v = state.values ?? {};
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label={t("amount")}
        name="amount"
        inputMode="decimal"
        required
        pattern="\d{1,9}(\.\d{1,2})?"
        defaultValue={v.amount}
        error={err.amount}
      />
      <SelectField
        label={t("modeLabel")}
        name="mode"
        defaultValue={v.mode ?? "CASH"}
        error={err.mode}
        options={PAYMENT_MODES.map((m) => ({ value: m, label: t(`mode.${m}`) }))}
      />
      <Field label={t("reference")} name="reference" maxLength={100} defaultValue={v.reference} error={err.reference} />
      <Field label={t("notes")} name="notes" maxLength={500} defaultValue={v.notes} error={err.notes} />
    </div>
  );
}

/** Advance (no invoice yet) or payment against the final invoice; the server decides which. */
export function PaymentForm({ orderId, requestId, isAdvance, due }: { orderId: number; requestId: string; isAdvance: boolean; due: string | null }) {
  const t = useTranslations("payments");
  const [state, action] = useActionState(recordPaymentAction, initialFormState);
  const formKey = useResponseKey(state);
  return (
    <Card id="payment" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>{isAdvance ? t("recordAdvance") : t("recordPayment")}</CardTitle>
        <CardDescription>{isAdvance ? t("advanceHint") : t("dueHint", { due: due ?? "" })}</CardDescription>
      </CardHeader>
      <CardContent>
        <form key={formKey} action={action} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="requestId" value={requestId} />
          <FormMessage message={state.message} ok={state.ok} />
          <MoneyFields state={state} />
          <SubmitButton className="justify-self-start">{t("save")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

export function RefundForm({ orderId, requestId, excess }: { orderId: number; requestId: string; excess: string }) {
  const t = useTranslations("payments");
  const [state, action] = useActionState(recordRefundAction, initialFormState);
  const formKey = useResponseKey(state);
  return (
    <Card id="refund" className="scroll-mt-24 ring-2 ring-(--dash-amber)/35">
      <CardHeader>
        <CardTitle>{t("refundTitle")}</CardTitle>
        <CardDescription>{t("refundHint", { excess })}</CardDescription>
      </CardHeader>
      <CardContent>
        <form key={formKey} action={action} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="requestId" value={requestId} />
          <FormMessage message={state.message} ok={state.ok} />
          <MoneyFields state={state} />
          <SubmitButton className="justify-self-start">{t("refund")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

export function VoidPaymentForm({ orderId, payments }: { orderId: number; payments: { id: number; label: string }[] }) {
  const t = useTranslations("payments");
  const [state, action] = useActionState(voidPaymentAction, initialFormState);
  const successKey = useSuccessKey(state);
  const message = useFlashMessage(state);
  if (payments.length === 0 && !message) return null;
  return (
    <section className="grid content-start gap-3">
      <header className="grid gap-1">
        <h3 className="text-sm font-semibold">{t("voidTitle")}</h3>
        <p className="text-[13px] text-muted-foreground">{t("voidHint")}</p>
      </header>
      <div>
        <form key={successKey} action={action} onReset={keepValues} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <FormMessage message={message} ok={state.ok} />
          {payments.length > 0 && (
            <>
              <SelectField label={t("choosePayment")} name="paymentId" options={payments.map((p) => ({ value: String(p.id), label: p.label }))} />
              <Field label={t("reason")} name="reason" required minLength={3} maxLength={500} error={state.fieldErrors?.reason} />
              <SubmitButton variant="destructive" className="justify-self-start">
                {t("void")}
              </SubmitButton>
            </>
          )}
        </form>
      </div>
    </section>
  );
}
