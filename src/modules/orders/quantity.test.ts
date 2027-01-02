import { describe, expect, it } from "vitest";
import { limitQuantity } from "./quantity";

describe("limitQuantity", () => {
  it("keeps a number within what is available", () => {
    expect(limitQuantity("5", 65, "")).toEqual({ quantity: "5", warning: null });
    expect(limitQuantity("65", 65, "6")).toEqual({ quantity: "65", warning: null });
  });

  it("stops at the available count", () => {
    expect(limitQuantity("66", 65, "6")).toEqual({ quantity: "65", warning: "max" });
  });

  it("refuses zero", () => {
    expect(limitQuantity("0", 65, "")).toEqual({ quantity: "", warning: "min" });
    expect(limitQuantity("000", 65, "")).toEqual({ quantity: "", warning: "min" });
  });

  it("ignores anything that is not a whole number", () => {
    for (const typed of ["-1", "1.5", "2e3", " "]) {
      expect(limitQuantity(typed, 65, "4")).toEqual({ quantity: "4", warning: null });
    }
  });

  it("lets the box be cleared", () => {
    expect(limitQuantity("", 65, "4")).toEqual({ quantity: "", warning: null });
  });
});
