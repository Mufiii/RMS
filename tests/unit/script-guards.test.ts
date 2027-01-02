import { describe, expect, it } from "vitest";
import { demoSeedRefusal, importRefusals, type ImportTarget } from "../../scripts/guards";

describe("demo seed guard", () => {
  it("refuses demo data on a live server, allows it in development", () => {
    expect(demoSeedRefusal({ SEED_DEV_DATA: "true", NODE_ENV: "production" })).not.toBeNull();
    expect(demoSeedRefusal({ SEED_DEV_DATA: "true", COOKIE_SECURE: "true" })).not.toBeNull();
    expect(demoSeedRefusal({ SEED_DEV_DATA: "true", COOKIE_SECURE: "false" })).toBeNull();
    expect(demoSeedRefusal({ SEED_DEV_DATA: "false", NODE_ENV: "production" })).toBeNull();
  });
});

describe("import guard", () => {
  const fresh: ImportTarget = {
    database: "rms", confirmedDatabase: "rms", customers: 0, products: 0, orders: 0, payments: 0, earlierImports: 0, activeDemoUsers: 0,
  };

  it("lets the first import into a new database through", () => {
    expect(importRefusals(fresh)).toEqual([]);
  });

  it.each<[string, Partial<ImportTarget>]>([
    ["the database is not named", { confirmedDatabase: undefined }],
    ["another database is named", { confirmedDatabase: "rms_test" }],
    ["a customer was already typed in", { customers: 1 }],
    ["a product was already typed in", { products: 1 }],
    ["there are orders", { orders: 1 }],
    ["there are payments", { payments: 1 }],
    ["an import already ran", { earlierImports: 1 }],
    ["the demo login is active", { activeDemoUsers: 1 }],
  ])("refuses when %s", (_, change) => {
    expect(importRefusals({ ...fresh, ...change })).toHaveLength(1);
  });
});
