"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useFlashMessage } from "@/components/flash";
import { Field, FormMessage, keepValues, SelectField, SubmitButton, useSuccessKey } from "@/components/form";
import { initialFormState } from "@/lib/form-state";
import { cancelOrderAction, issueItemsAction, voidLineAction } from "@/modules/orders/actions";
import { type EditorProduct, ItemsEditor } from "../items-editor";

export function IssueForm({
  orderId,
  requestId,
  products,
  canBackdate,
  today,
  minDate,
}: {
  orderId: number;
  requestId: string;
  products: EditorProduct[];
  canBackdate: boolean;
  today: string;
  minDate: string;
}) {
  const t = useTranslations("orders");
  const [state, action] = useActionState(issueItemsAction, initialFormState);
  const formKey = useSuccessKey(state);
  const message = useFlashMessage(state);
  const err = state.fieldErrors ?? {};
  const v = state.values ?? {};
  return (
    <Card id="issue" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>{t("issueTitle")}</CardTitle>
        <CardDescription>{t("issueHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        {/* Remount after success so the editor starts empty again. */}
        <form key={formKey} action={action} onReset={keepValues} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="requestId" value={requestId} />
          <FormMessage message={message} ok={state.ok} />
          <ItemsEditor products={products} error={err.lines} />
          <Field label={t("issueNotes")} name="notes" maxLength={500} defaultValue={v.notes} error={err.notes} />
          {canBackdate && (
            <Field
              label={t("date")}
              name="date"
              type="date"
              min={minDate}
              max={today}
              defaultValue={v.date ?? today}
              error={err.date}
              hint={t("dateHint")}
              className="max-w-xs"
            />
          )}
          <SubmitButton className="justify-self-start">{t("issue")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

export function VoidLineForm({ orderId, lines }: { orderId: number; lines: { id: number; label: string }[] }) {
  const t = useTranslations("orders");
  const [state, action] = useActionState(voidLineAction, initialFormState);
  const formKey = useSuccessKey(state);
  const message = useFlashMessage(state);
  if (lines.length === 0 && !message) return null;
  return (
    <section className="grid content-start gap-3">
      <header className="grid gap-1">
        <h3 className="text-sm font-semibold">{t("voidTitle")}</h3>
        <p className="text-[13px] text-muted-foreground">{t("voidHint")}</p>
      </header>
      <div>
        <form key={formKey} action={action} onReset={keepValues} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <FormMessage message={message} ok={state.ok} />
          {lines.length > 0 && (
            <>
              <SelectField label={t("chooseLine")} name="lineId" options={lines.map((l) => ({ value: String(l.id), label: l.label }))} />
              <Field label={t("reason")} name="reason" required minLength={3} maxLength={500} error={state.fieldErrors?.reason} />
              <SubmitButton variant="destructive" className="justify-self-start">
                {t("voidLine")}
              </SubmitButton>
            </>
          )}
        </form>
      </div>
    </section>
  );
}

export function CancelOrderForm({ orderId }: { orderId: number }) {
  const t = useTranslations("orders");
  const [state, action] = useActionState(cancelOrderAction, initialFormState);
  const message = useFlashMessage(state);
  return (
    <section className="grid content-start gap-3">
      <header className="grid gap-1">
        <h3 className="text-sm font-semibold">{t("cancelTitle")}</h3>
        <p className="text-[13px] text-muted-foreground">{t("cancelHint")}</p>
      </header>
      <div>
        <form action={action} className="grid gap-4">
          <input type="hidden" name="orderId" value={orderId} />
          <FormMessage message={message} ok={state.ok} />
          <Field label={t("reason")} name="reason" required minLength={3} maxLength={500} error={state.fieldErrors?.reason} />
          <SubmitButton variant="destructive" className="justify-self-start">
            {t("cancel")}
          </SubmitButton>
        </form>
      </div>
    </section>
  );
}
