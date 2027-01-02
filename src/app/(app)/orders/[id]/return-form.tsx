"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { useFlashMessage } from "@/components/flash";
import { Field, FormMessage, keepValues, SelectField, SubmitButton, useSuccessKey } from "@/components/form";
import { initialFormState } from "@/lib/form-state";
import { voidReturnAction } from "@/modules/returns/actions";

export function VoidReturnForm({ orderId, returns }: { orderId: number; returns: { id: number; label: string }[] }) {
  const t = useTranslations("returns");
  const [state, action] = useActionState(voidReturnAction, initialFormState);
  const successKey = useSuccessKey(state);
  const message = useFlashMessage(state);
  if (returns.length === 0 && !message) return null;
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
          {returns.length > 0 && (
            <>
              <SelectField label={t("chooseReturn")} name="returnId" options={returns.map((r) => ({ value: String(r.id), label: r.label }))} />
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
