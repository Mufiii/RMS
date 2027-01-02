/** Checks that stop the one-off scripts from harming a live shop. */

/** The demo account `prisma/seed.ts` creates when SEED_DEV_DATA=true; its password is in the README. */
export const DEMO_STAFF = { username: "staff", fullName: "Demo Staff" } as const;

/** Why the demo data must not be seeded here, or null when it may. */
export function demoSeedRefusal(env: Record<string, string | undefined>): string | null {
  if (env.SEED_DEV_DATA !== "true") return null;
  // COOKIE_SECURE=true means the app is served over HTTPS, i.e. the live VPS.
  if (env.NODE_ENV !== "production" && env.COOKIE_SECURE !== "true") return null;
  return "SEED_DEV_DATA=true adds a demo login whose password is public. Set it to false on a live server.";
}

export type ImportTarget = {
  /** Database named in DATABASE_URL. */
  database: string;
  /** Database the operator typed with --database=. */
  confirmedDatabase: string | undefined;
  customers: number;
  products: number;
  orders: number;
  payments: number;
  earlierImports: number;
  activeDemoUsers: number;
};

/** Reasons not to wipe and import. Empty means it is safe to go on. */
export function importRefusals(t: ImportTarget): string[] {
  const out: string[] = [];
  if (t.confirmedDatabase !== t.database) {
    out.push(`Add --database=${t.database} to confirm which database is wiped.`);
  }
  if (t.orders > 0 || t.payments > 0) {
    out.push(`The database has ${t.orders} orders and ${t.payments} payments. The import would erase them.`);
  }
  if (t.customers > 0 || t.products > 0) {
    out.push(`The database has ${t.customers} customers and ${t.products} products. The import would erase them.`);
  }
  if (t.earlierImports > 0) out.push("An import has already run on this database.");
  if (t.activeDemoUsers > 0) out.push(`The demo login "${DEMO_STAFF.username}" is active. Deactivate it first.`);
  return out;
}
