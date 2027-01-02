import { describe, expect, it } from "vitest";
import { EMPTY_DRAFT, setDamaged, setLost, setQty, toEntry } from "./draft";

describe("return draft", () => {
  it("keeps the quantity between none and what is out", () => {
    expect(setQty(EMPTY_DRAFT, 9, 4).qty).toBe(4);
    expect(setQty(EMPTY_DRAFT, -1, 4).qty).toBe(0);
    expect(setQty(EMPTY_DRAFT, Number.NaN, 4).qty).toBe(0);
  });

  it("counts everything as good unless marked otherwise", () => {
    expect(toEntry(7, setQty(EMPTY_DRAFT, 4, 4))).toMatchObject({ issueLineId: 7, good: 4, damaged: 0, lost: 0 });
  });

  it("never marks more damaged and lost than are coming back", () => {
    const d = setLost(setDamaged(setQty(EMPTY_DRAFT, 5, 10), 3), 9);
    expect(d).toMatchObject({ damaged: 3, lost: 2 });
    expect(toEntry(1, d)).toMatchObject({ good: 0, damaged: 3, lost: 2 });
  });

  it("trims damaged and lost when the quantity is lowered", () => {
    const d = setLost(setDamaged(setQty(EMPTY_DRAFT, 5, 5), 3), 2);
    expect(setQty(d, 2, 5)).toMatchObject({ qty: 2, damaged: 2, lost: 0 });
  });

  it("drops the charge and note of a condition with no pieces", () => {
    const d = { ...setQty(EMPTY_DRAFT, 2, 2), damagedAmount: "50", damagedNote: "Bent" };
    expect(toEntry(1, d)).toMatchObject({ damagedAmount: "", damagedNote: "" });
  });
});
