import { describe, expect, it } from "vitest";
import { periodRange } from "./filters";

describe("periodRange", () => {
  const today = "2027-01-01";

  it("covers the preset periods", () => {
    expect(periodRange("today", today)).toEqual({ from: today, to: today });
    expect(periodRange("yesterday", today)).toEqual({ from: "2026-12-31", to: "2026-12-31" });
    expect(periodRange("week", today)).toEqual({ from: "2026-12-26", to: today });
    expect(periodRange("month", "2027-01-15")).toEqual({ from: "2027-01-01", to: "2027-01-15" });
    expect(periodRange("all", today)).toEqual({});
  });

  it("repairs a custom range: ends swapped, bad or future dates become today", () => {
    expect(periodRange("custom", today, "2026-12-20", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-20" });
    expect(periodRange("custom", today, "nonsense", "2027-05-01")).toEqual({ from: today, to: today });
    expect(periodRange("custom", today, "2026-12-30")).toEqual({ from: "2026-12-30", to: today });
  });
});
