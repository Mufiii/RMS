export type QuantityWarning = "max" | "min" | null;

/**
 * What the quantity box holds after a keystroke: whole numbers from 1 to `available`.
 * Anything else is refused as it is typed; the server checks the stock again.
 */
export function limitQuantity(typed: string, available: number, previous: string): { quantity: string; warning: QuantityWarning } {
  if (!/^\d*$/.test(typed)) return { quantity: previous, warning: null };
  if (typed === "") return { quantity: "", warning: null };
  const n = Number(typed);
  if (n === 0) return { quantity: "", warning: "min" };
  if (n > available) return { quantity: String(available), warning: "max" };
  return { quantity: String(n), warning: null };
}
