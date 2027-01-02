"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorState, formValues, zodFieldErrors, type FormState } from "@/lib/action";
import { requireActionPermission } from "@/modules/auth/session";
import { createInvoiceSchema, discountSchema } from "./schema";
import { cancelInvoice, createInvoice } from "./service";

function refresh(orderId: number) {
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/customers", "layout");
}

export async function createInvoiceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  let invoice: { id: number; orderId: number };
  try {
    const actor = await requireActionPermission("invoice.create");
    const parsed = createInvoiceSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { ok: false, fieldErrors: await zodFieldErrors(parsed.error), values };
    if (parsed.data.discount) await requireActionPermission("invoice.discount");
    invoice = await createInvoice(actor, parsed.data);
  } catch (e) {
    return errorState(e, values);
  }
  refresh(invoice.orderId);
  redirect(`/orders/${invoice.orderId}?saved=settled`);
}

/** Admin discount on finalized charges: they are cancelled and redone with it (both kept on record). */
export async function discountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  let orderId: number;
  try {
    const actor = await requireActionPermission("invoice.discount");
    const parsed = discountSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { ok: false, fieldErrors: await zodFieldErrors(parsed.error), values };
    const { invoiceId, reason, discount } = parsed.data;
    ({ orderId } = await cancelInvoice(actor, { invoiceId, reason, reissue: { amount: discount, reason } }));
  } catch (e) {
    return errorState(e, values);
  }
  refresh(orderId);
  redirect(`/orders/${orderId}?saved=discount`);
}
