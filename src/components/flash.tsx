"use client";

import { type ComponentProps, useEffect, useState } from "react";
import { Notice } from "@/components/notice";
import type { FormState } from "@/lib/form-state";

/** How long a "done" message stays on screen before it closes itself. */
export const FLASH_MS = 5000;
const SAVED_PARAMS = ["saved", "receipt"];

/**
 * A form's message, with success messages closing themselves after a few
 * seconds. Errors stay until the next submit: the user still has to fix them.
 */
export function useFlashMessage(state: FormState): string | undefined {
  // Remember which result was closed, so the next result shows again.
  const [closed, setClosed] = useState<FormState | null>(null);
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const id = setTimeout(() => setClosed(state), FLASH_MS);
    return () => clearTimeout(id);
  }, [state]);
  return closed === state ? undefined : state.message;
}

/**
 * A notice that closes itself after a few seconds, for "saved" banners driven
 * by a `?saved=…` query. The countdown waits while the pointer or keyboard
 * focus is on it, so its buttons (e.g. Print) can't vanish under the user.
 * The query is dropped from the URL on close, so a reload doesn't show it again.
 */
export function FlashNotice(props: ComponentProps<typeof Notice>) {
  const [open, setOpen] = useState(true);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!open || held) return;
    const id = setTimeout(() => {
      setOpen(false);
      const url = new URL(window.location.href);
      for (const p of SAVED_PARAMS) url.searchParams.delete(p);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }, FLASH_MS);
    return () => clearTimeout(id);
  }, [open, held]);
  if (!open) return null;
  return (
    <Notice onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} {...props} />
  );
}
