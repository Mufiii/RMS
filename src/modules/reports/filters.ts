/**
 * Reports page and CSV route: which tab a report is on, which period a tab
 * shows, and the links between them. Pure: no database, no clock ("today" is
 * always passed in), so the client filter can import it too.
 */
import { addDays, fiscalYear, isIsoDate, monthStart } from "@/lib/dates";
import { periodRange } from "@/modules/payments/filters";

export const TABS = ["financial", "rentals", "outstanding", "products"] as const;
export type Tab = (typeof TABS)[number];

export const REPORTS = ["collections", "charges", "payments", "rentals", "balances", "customers", "revenue", "inventory"] as const;
export type ReportName = (typeof REPORTS)[number];

/** Reports over a date range; the others (balances, customers, inventory) are a snapshot. */
export const RANGED: ReadonlySet<ReportName> = new Set<ReportName>(["collections", "charges", "payments", "rentals", "revenue"]);

/** Screens show at most this many rows; totals, KPIs and CSV always cover every row. */
export const SHOW_LIMIT = 100;

/** Which tab each CSV report belongs to. */
export function tabOf(name: ReportName): Tab {
  switch (name) {
    case "collections":
    case "charges":
    case "payments":
      return "financial";
    case "rentals":
      return "rentals";
    case "balances":
    case "customers":
      return "outstanding";
    case "revenue":
    case "inventory":
      return "products";
  }
}

/** Presets a period parameter can take. "all" is offered on Outstanding only. */
export const PERIODS = ["today", "yesterday", "week", "month", "lastMonth", "fy", "custom"] as const;
export type Period = "all" | (typeof PERIODS)[number];

export function periodsFor(tab: Tab): readonly Period[] {
  return tab === "outstanding" ? ["all", ...PERIODS] : PERIODS;
}

export function defaultPeriod(tab: Tab): Period {
  return tab === "outstanding" ? "all" : "month";
}

/** Old `r` values from bookmarks and links (dashboard tile included) → the tab that now shows them. */
const OLD_R: Record<string, Tab> = {
  collections: "financial",
  payments: "financial",
  rentals: "rentals",
  customers: "outstanding",
  inventory: "products",
};

/** A valid `tab` wins; else a known old `r` is mapped; else Financial. */
export function resolveTab(params: { tab?: unknown; r?: unknown }): Tab {
  const tab = (TABS as readonly unknown[]).includes(params.tab) ? (params.tab as Tab) : null;
  if (tab) return tab;
  const mapped = typeof params.r === "string" ? OLD_R[params.r] : undefined;
  return mapped ?? "financial";
}

export type Range = { from: string; to: string };

/** Reads `from` and `to` (ISO dates, never after today; a `from` later than `to` becomes `to`). Capped to one year when `capped`. */
export function parseRange(params: { from?: unknown; to?: unknown }, today: string, isIso: (s: string) => boolean, capped = true): Range {
  const pick = (v: unknown) => (typeof v === "string" && isIso(v) && v <= today ? v : null);
  const to = pick(params.to) ?? today;
  let from = pick(params.from) ?? monthStart(today);
  if (from > to) from = to;
  if (capped && from < addDays(to, -365)) from = addDays(to, -365);
  return { from, to };
}

function nonEmpty(v: unknown): boolean {
  return typeof v === "string" && v !== "";
}

/**
 * The period a tab shows. `range` when the tab offers it; else, with no
 * `range` but a `from` or `to`, custom (old bookmarks); else the tab's default.
 */
export function resolvePeriod(tab: Tab, params: { range?: unknown; from?: unknown; to?: unknown }): Period {
  const offered = periodsFor(tab) as readonly string[];
  if (typeof params.range === "string" && offered.includes(params.range)) return params.range as Period;
  if ((params.range === undefined || params.range === "") && (nonEmpty(params.from) || nonEmpty(params.to))) return "custom";
  return defaultPeriod(tab);
}

/**
 * The dates a period covers. Financial, Rentals and Products are capped to
 * one year; Outstanding is not. `cut` is true when a typed `from` was
 * earlier than that cap, so the page can say which dates are shown instead.
 */
export function resolveRange(
  tab: Tab,
  params: { range?: unknown; from?: unknown; to?: unknown },
  today: string,
): { period: Period; range: Range | null; cut: boolean } {
  const period = resolvePeriod(tab, params);
  const capped = tab !== "outstanding";
  let range: Range | null;
  switch (period) {
    case "all":
      range = null;
      break;
    case "today":
    case "yesterday":
    case "week":
    case "month": {
      const { from = today, to = today } = periodRange(period, today);
      range = { from, to };
      break;
    }
    case "lastMonth": {
      const to = addDays(monthStart(today), -1);
      range = { from: monthStart(to), to };
      break;
    }
    case "fy":
      range = { from: `${fiscalYear(today).slice(0, 4)}-04-01`, to: today };
      break;
    case "custom":
      range = parseRange(params, today, isIsoDate, capped);
      break;
  }
  const typedFrom = typeof params.from === "string" && isIsoDate(params.from) && params.from <= today ? params.from : null;
  const cut = period === "custom" && capped && range !== null && typedFrom !== null && typedFrom < addDays(range.to, -365);
  return { period, range, cut };
}

/**
 * Query string that keeps a period on a link: nothing for the tab's default,
 * `range` for another preset, and the dates for a custom range.
 */
export function rangeParams(tab: Tab, period: Period, range: Range | null): Record<string, string> {
  if (period === "custom" && range) return { range: "custom", from: range.from, to: range.to };
  if (period === defaultPeriod(tab)) return {};
  return { range: period };
}
