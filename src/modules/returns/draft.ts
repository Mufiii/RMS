/**
 * What the return popup holds for one line while it is being filled in: how many
 * are coming back, and how many of those are damaged or lost. The rest are good.
 *
 * PURE: the server re-checks everything.
 */
export type ReturnDraft = {
  qty: number;
  damaged: number;
  lost: number;
  damagedAmount: string;
  damagedNote: string;
  lostAmount: string;
  lostNote: string;
};

export const EMPTY_DRAFT: ReturnDraft = { qty: 0, damaged: 0, lost: 0, damagedAmount: "", damagedNote: "", lostAmount: "", lostNote: "" };

const clamp = (n: number, max: number) => Math.min(Math.max(0, Math.trunc(n) || 0), Math.max(0, max));

export function setQty(d: ReturnDraft, qty: number, outstanding: number): ReturnDraft {
  const q = clamp(qty, outstanding);
  const damaged = Math.min(d.damaged, q);
  return { ...d, qty: q, damaged, lost: Math.min(d.lost, q - damaged) };
}

export const setDamaged = (d: ReturnDraft, n: number): ReturnDraft => ({ ...d, damaged: clamp(n, d.qty - d.lost) });
export const setLost = (d: ReturnDraft, n: number): ReturnDraft => ({ ...d, lost: clamp(n, d.qty - d.damaged) });

/** The `entries` field the return action reads; lines with nothing coming back are left out. */
export function toEntry(issueLineId: number, d: ReturnDraft) {
  return {
    issueLineId,
    good: d.qty - d.damaged - d.lost,
    damaged: d.damaged,
    lost: d.lost,
    damagedAmount: d.damaged ? d.damagedAmount.trim() : "",
    damagedNote: d.damaged ? d.damagedNote.trim() : "",
    lostAmount: d.lost ? d.lostAmount.trim() : "",
    lostNote: d.lost ? d.lostNote.trim() : "",
  };
}
