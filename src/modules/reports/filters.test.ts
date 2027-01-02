import { describe, expect, it } from "vitest";
import { isIsoDate } from "@/lib/dates";
import { defaultPeriod, parseRange, periodsFor, rangeParams, RANGED, resolveRange, resolveTab, REPORTS, SHOW_LIMIT, tabOf } from "./filters";

const today = "2027-01-01";
const thisMonth = { from: "2027-01-01", to: "2027-01-01" };

describe("resolveTab", () => {
  it("a valid tab wins over an old r", () => {
    expect(resolveTab({ tab: "products", r: "customers" })).toBe("products");
  });

  it("maps each old r to the tab that now shows it", () => {
    expect(resolveTab({ r: "collections" })).toBe("financial");
    expect(resolveTab({ r: "payments" })).toBe("financial");
    expect(resolveTab({ r: "rentals" })).toBe("rentals");
    expect(resolveTab({ r: "customers" })).toBe("outstanding");
    expect(resolveTab({ r: "inventory" })).toBe("products");
  });

  it("falls back to Financial when the tab is invalid and the r is unknown or missing", () => {
    expect(resolveTab({})).toBe("financial");
    expect(resolveTab({ tab: "nope" })).toBe("financial");
    expect(resolveTab({ tab: ["rentals"], r: "unknown" })).toBe("financial");
  });
});

describe("tabOf and the report lists", () => {
  it("every CSV report belongs to one tab", () => {
    expect(REPORTS.map((name) => [name, tabOf(name)])).toEqual([
      ["collections", "financial"],
      ["charges", "financial"],
      ["payments", "financial"],
      ["rentals", "rentals"],
      ["balances", "outstanding"],
      ["customers", "outstanding"],
      ["revenue", "products"],
      ["inventory", "products"],
    ]);
  });

  it("only the five date-range reports are ranged", () => {
    expect([...RANGED].sort()).toEqual(["charges", "collections", "payments", "rentals", "revenue"]);
  });

  it("Outstanding offers all time; the other tabs do not", () => {
    expect(periodsFor("outstanding")[0]).toBe("all");
    expect(periodsFor("financial")).not.toContain("all");
    expect(defaultPeriod("outstanding")).toBe("all");
    expect(defaultPeriod("financial")).toBe("month");
  });

  it("the screen shows at most 100 rows", () => {
    expect(SHOW_LIMIT).toBe(100);
  });
});

describe("resolveRange", () => {
  it("financial defaults to this month so far", () => {
    expect(resolveRange("financial", {}, today)).toEqual({ period: "month", range: thisMonth, cut: false });
  });

  it("presets for 2027-01-01", () => {
    expect(resolveRange("financial", { range: "today" }, today).range).toEqual(thisMonth);
    expect(resolveRange("financial", { range: "yesterday" }, today).range).toEqual({ from: "2026-12-31", to: "2026-12-31" });
    expect(resolveRange("rentals", { range: "week" }, today).range).toEqual({ from: "2026-12-26", to: "2027-01-01" });
    expect(resolveRange("financial", { range: "lastMonth" }, today).range).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolveRange("products", { range: "fy" }, today).range).toEqual({ from: "2026-04-01", to: "2027-01-01" });
  });

  it("outstanding defaults to all time, which has no range", () => {
    expect(resolveRange("outstanding", {}, today)).toEqual({ period: "all", range: null, cut: false });
    expect(resolveRange("outstanding", { range: "month" }, today).range).toEqual(thisMonth);
  });

  it("all is not offered on Financial, so it shows this month", () => {
    expect(resolveRange("financial", { range: "all" }, today).period).toBe("month");
  });

  it("no range but a from or to is a custom range (old bookmarks)", () => {
    expect(resolveRange("financial", { from: "2026-12-01" }, today)).toEqual({
      period: "custom",
      range: { from: "2026-12-01", to: "2027-01-01" },
      cut: false,
    });
    expect(resolveRange("financial", { from: "2026-12-05", to: "2026-12-10" }, today).range).toEqual({ from: "2026-12-05", to: "2026-12-10" });
  });

  it("an unknown range with a from falls back to the tab default, not custom", () => {
    expect(resolveRange("financial", { range: "garbage", from: "2026-12-01" }, today).period).toBe("month");
  });

  it("Financial, Rentals and Products are capped to one year and say so when a typed from was cut", () => {
    const cut = resolveRange("financial", { range: "custom", from: "2020-01-01", to: "2027-01-01" }, today);
    expect(cut).toEqual({ period: "custom", range: { from: "2026-01-01", to: "2027-01-01" }, cut: true });
    expect(resolveRange("rentals", { range: "custom", from: "2026-06-01", to: "2027-01-01" }, today).cut).toBe(false);
  });

  it("Outstanding has no cap", () => {
    expect(resolveRange("outstanding", { range: "custom", from: "2020-01-01" }, today)).toEqual({
      period: "custom",
      range: { from: "2020-01-01", to: "2027-01-01" },
      cut: false,
    });
  });

  it("a future from is never used", () => {
    expect(resolveRange("financial", { range: "custom", from: "2030-01-01" }, today).range).toEqual({ from: "2027-01-01", to: "2027-01-01" });
  });
});

describe("parseRange", () => {
  it("skips the one-year cap when it is not capped", () => {
    expect(parseRange({ from: "2020-01-01" }, today, isIsoDate, false)).toEqual({ from: "2020-01-01", to: "2027-01-01" });
  });
});

describe("rangeParams", () => {
  it("is empty for the tab's default period, names other presets, and carries the dates of a custom range", () => {
    expect(rangeParams("financial", "month", thisMonth)).toEqual({});
    expect(rangeParams("outstanding", "all", null)).toEqual({});
    expect(rangeParams("financial", "yesterday", { from: "2026-12-31", to: "2026-12-31" })).toEqual({ range: "yesterday" });
    expect(rangeParams("outstanding", "month", thisMonth)).toEqual({ range: "month" });
    expect(rangeParams("rentals", "custom", { from: "2026-12-01", to: "2027-01-01" })).toEqual({ range: "custom", from: "2026-12-01", to: "2027-01-01" });
  });
});
