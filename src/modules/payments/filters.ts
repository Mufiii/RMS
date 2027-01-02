import { addDays, isIsoDate, monthStart } from "@/lib/dates";

export const PERIODS = ["today", "yesterday", "week", "month", "all", "custom"] as const;
export type Period = (typeof PERIODS)[number];

export const PAYMENT_TABS = ["all", "received", "refunded"] as const;
export type PaymentTab = (typeof PAYMENT_TABS)[number];

/**
 * The payment-date range behind a Payments page filter. "week" is the last
 * seven days, "all" has no limits. A custom range ignores bad or future dates
 * and swaps the ends if they are the wrong way round.
 */
export function periodRange(period: Period, today: string, from = "", to = ""): { from?: string; to?: string } {
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const day = addDays(today, -1);
      return { from: day, to: day };
    }
    case "week":
      return { from: addDays(today, -6), to: today };
    case "month":
      return { from: monthStart(today), to: today };
    case "all":
      return {};
    case "custom": {
      const valid = (d: string) => (isIsoDate(d) && d <= today ? d : today);
      const [a, b] = [valid(from), valid(to)];
      return a <= b ? { from: a, to: b } : { from: b, to: a };
    }
  }
}
