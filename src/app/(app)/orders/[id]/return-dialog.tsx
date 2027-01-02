"use client";

import { type ComponentProps, type FormEvent, startTransition, useActionState, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { CheckCheck, Minus, PackageCheck, Plus } from "lucide-react";
import { useFlashMessage } from "@/components/flash";
import { Field, FormMessage } from "@/components/form";
import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type FormState, initialFormState } from "@/lib/form-state";
import { cn } from "@/lib/utils";
import { recordReturnAction } from "@/modules/returns/actions";
import { EMPTY_DRAFT, type ReturnDraft, setDamaged, setLost, setQty, toEntry } from "@/modules/returns/draft";

export type ReturnableLine = {
  id: number;
  label: string;
  serial: string | null;
  outstanding: number;
  issuedOn: string; // DD-MM-YYYY
  rate: string; // "₹10.00/day"
};

/* The popup is open while the URL ends in #return, so the top bar's button and the
   "Record return" shortcut in the orders list both open it. */
const HASH = "#return";
const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};
function closeDialog() {
  if (window.location.hash !== HASH) return;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Stays on the page while the order is open, so "Return recorded" outlives the popup. */
export function ReturnDialog({
  orderId,
  requestId,
  orderNo,
  lines,
  canBackdate,
  today,
  total,
}: {
  orderId: number;
  requestId: string;
  orderNo: string;
  lines: ReturnableLine[];
  canBackdate: boolean;
  today: string;
  /** The order's rent and charges so far, already formatted. */
  total: string;
}) {
  const t = useTranslations("returns");
  const [state, action, pending] = useActionState(async (prev: FormState, data: FormData) => {
    const result = await recordReturnAction(prev, data);
    if (result.ok) closeDialog();
    return result;
  }, initialFormState);
  const message = useFlashMessage(state);
  // An error belongs to the popup it happened in: don't show it again on reopening.
  const [dismissed, setDismissed] = useState<FormState | null>(null);
  const atHash = useSyncExternalStore(subscribe, () => window.location.hash === HASH, () => false);
  const outstanding = lines.reduce((n, l) => n + l.outstanding, 0);

  return (
    <>
      {state.ok && message && <Notice tone="success">{message}</Notice>}
      <Dialog
        open={atHash && lines.length > 0}
        onOpenChange={(open) => {
          if (open) return;
          setDismissed(state);
          closeDialog();
        }}
      >
        <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto p-5 sm:max-w-lg">
          <DialogHeader className="flex-row items-center gap-3 border-b pr-8 pb-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <PackageCheck className="size-5" aria-hidden />
            </span>
            <span className="grid gap-1">
              <DialogTitle className="text-lg">{t("title")}</DialogTitle>
              <DialogDescription>
                {orderNo} · {t("piecesOutstanding", { count: outstanding })}
              </DialogDescription>
            </span>
          </DialogHeader>
          <ReturnFields
            orderId={orderId} requestId={requestId}
            lines={lines}
            canBackdate={canBackdate}
            today={today}
            total={total}
            action={action}
            pending={pending}
            error={state.ok || state === dismissed ? undefined : state}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Mounted each time the popup opens, so it always starts empty. */
function ReturnFields({
  orderId,
  requestId,
  lines,
  canBackdate,
  today,
  total,
  action,
  pending,
  error,
}: {
  orderId: number;
  requestId: string;
  lines: ReturnableLine[];
  canBackdate: boolean;
  today: string;
  total: string;
  action: (data: FormData) => void;
  pending: boolean;
  error?: FormState;
}) {
  const t = useTranslations("returns");
  const [drafts, setDrafts] = useState<Record<number, ReturnDraft>>({});
  const [report, setReport] = useState(false);
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(today);

  const get = (id: number) => drafts[id] ?? EMPTY_DRAFT;
  const change = (id: number, next: (d: ReturnDraft) => ReturnDraft) => setDrafts((all) => ({ ...all, [id]: next(all[id] ?? EMPTY_DRAFT) }));

  const outstanding = lines.reduce((n, l) => n + l.outstanding, 0);
  const returning = lines.reduce((n, l) => n + get(l.id).qty, 0);
  const entries = lines.filter((l) => get(l.id).qty > 0).map((l) => toEntry(l.id, get(l.id)));

  const returnAll = () =>
    setDrafts((all) => Object.fromEntries(lines.map((l) => [l.id, setQty(all[l.id] ?? EMPTY_DRAFT, l.outstanding, l.outstanding)])));

  const toggleReport = (on: boolean) => {
    setReport(on);
    // Unticked means everything is good: drop what was marked.
    if (!on) setDrafts((all) => Object.fromEntries(Object.entries(all).map(([id, d]) => [id, { ...EMPTY_DRAFT, qty: d.qty }])));
  };

  // Not `action={…}`: React would reset the tick boxes after a refused return.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="entries" value={JSON.stringify(entries)} />
      <FormMessage message={error?.message} ok={false} />

      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{t("returningItems")}</h3>
        <Button type="button" variant="outline" size="sm" onClick={returnAll}>
          <CheckCheck />
          {t("returnAll")}
        </Button>
      </div>

      <ul className="grid gap-3" data-testid="return-lines">
        {lines.map((l) => {
          const d = get(l.id);
          return (
            <li key={l.id} className={cn("grid gap-3 rounded-lg border p-3", d.qty > 0 && "border-primary/50")}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium">{l.label}</div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {t("outN", { count: l.outstanding })} · {l.rate} · {t("issuedOn", { date: l.issuedOn })}
                  </div>
                </div>
                <Stepper item={l.label} value={d.qty} max={l.outstanding} onChange={(n) => change(l.id, (x) => setQty(x, n, l.outstanding))} />
              </div>

              {report && d.qty > 0 && (
                <div className="grid gap-3 border-t pt-3">
                  {l.serial ? (
                    <div role="radiogroup" aria-label={l.label} className="flex flex-wrap gap-2">
                      {(["good", "damaged", "lost"] as const).map((c) => {
                        const current = d.damaged ? "damaged" : d.lost ? "lost" : "good";
                        return (
                          <label
                            key={c}
                            className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm", current === c && "border-primary bg-primary/5")}
                          >
                            <input
                              type="radio"
                              name={`unit-${l.id}`}
                              className="size-4"
                              checked={current === c}
                              onChange={() => change(l.id, (x) => ({ ...x, damaged: c === "damaged" ? 1 : 0, lost: c === "lost" ? 1 : 0 }))}
                            />
                            {t(c)}
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-end gap-3">
                      <CountBox label={t("damaged")} value={d.damaged} onChange={(n) => change(l.id, (x) => setDamaged(x, n))} />
                      <CountBox label={t("lost")} value={d.lost} onChange={(n) => change(l.id, (x) => setLost(x, n))} />
                      <span className="pb-2.5 text-xs text-muted-foreground tabular-nums">{t("goodN", { count: d.qty - d.damaged - d.lost })}</span>
                    </div>
                  )}
                  {d.damaged > 0 && (
                    <ChargeAndNote
                      item={l.label}
                      chargeLabel={t("damageCharge")}
                      noteLabel={t("damageNote")}
                      charge={d.damagedAmount}
                      note={d.damagedNote}
                      onCharge={(v) => change(l.id, (x) => ({ ...x, damagedAmount: v }))}
                      onNote={(v) => change(l.id, (x) => ({ ...x, damagedNote: v }))}
                    />
                  )}
                  {d.lost > 0 && (
                    <ChargeAndNote
                      item={l.label}
                      chargeLabel={t("lostCharge")}
                      noteLabel={t("lostNote")}
                      charge={d.lostAmount}
                      note={d.lostNote}
                      onCharge={(v) => change(l.id, (x) => ({ ...x, lostAmount: v }))}
                      onNote={(v) => change(l.id, (x) => ({ ...x, lostNote: v }))}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <input type="checkbox" className="size-4" checked={report} onChange={(e) => toggleReport(e.target.checked)} />
        {t("reportDamage")}
      </label>

      {canBackdate && (
        <Field label={t("date")} name="date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} error={error?.fieldErrors?.date} />
      )}
      <Field label={t("notes")} name="notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} error={error?.fieldErrors?.notes} />

      <dl className="grid gap-2 border-t pt-4 text-sm tabular-nums" data-testid="return-summary">
        <SummaryRow label={t("itemsReturning")} value={t("countOf", { count: returning, total: outstanding })} />
        <SummaryRow label={t("itemsRemaining")} value={String(outstanding - returning)} />
        <SummaryRow label={t("currentTotal")} value={total} />
      </dl>
      {error?.fieldErrors?.entries && <p className="text-sm text-destructive">{error.fieldErrors.entries}</p>}

      <Button type="submit" size="lg" className="h-11 w-full" disabled={pending || returning === 0}>
        {pending ? "…" : t("confirm")}
      </Button>
    </form>
  );
}

const digits = (s: string) => Number(s.replace(/\D/g, ""));

function Stepper({ item, value, max, onChange }: { item: string; value: number; max: number; onChange: (n: number) => void }) {
  const t = useTranslations("returns");
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label={t("oneLess", { item })} disabled={value <= 0} onClick={() => onChange(value - 1)}>
        <Minus />
      </Button>
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label={t("returningQty", { item })}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(digits(e.target.value))}
        className="h-9 w-12 rounded-lg bg-transparent text-center text-base font-semibold tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label={t("oneMore", { item })} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus />
      </Button>
    </div>
  );
}

function CountBox({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(digits(e.target.value))}
        className="h-10 w-20 text-base text-foreground"
      />
    </label>
  );
}

function ChargeAndNote({
  item,
  chargeLabel,
  noteLabel,
  charge,
  note,
  onCharge,
  onNote,
}: {
  item: string;
  chargeLabel: string;
  noteLabel: string;
  charge: string;
  note: string;
  onCharge: (v: string) => void;
  onNote: (v: string) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
      <LabeledInput label={chargeLabel} aria={`${chargeLabel} — ${item}`} inputMode="decimal" value={charge} onChange={(e) => onCharge(e.target.value)} />
      <LabeledInput label={noteLabel} aria={`${noteLabel} — ${item}`} required maxLength={500} value={note} onChange={(e) => onNote(e.target.value)} />
    </div>
  );
}

function LabeledInput({ label, aria, ...props }: { label: string; aria: string } & ComponentProps<typeof Input>) {
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <Input aria-label={aria} className="h-10 text-base text-foreground" {...props} />
    </label>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold">{value}</dd>
    </div>
  );
}
