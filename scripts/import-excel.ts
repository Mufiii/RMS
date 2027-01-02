/**
 * One-off go-live import: replaces ALL business data (customers, stock,
 * orders, bills, payments) with the shop's "Customers and Stock.xlsx".
 * Users, settings and the audit log are kept; one DATA_IMPORT audit row is added.
 *
 *   npx tsx scripts/import-excel.ts "<path to xlsx>" --dry-run   # show what would happen
 *   npx tsx scripts/import-excel.ts "<path to xlsx>" --confirm --database=<name>   # wipe and import (one transaction)
 *
 * Uses DATABASE_URL. Go-live runs once, on a newly migrated and seeded database: it refuses
 * when customers, products, orders, payments or an earlier import exist. Take a backup first (deploy/backup.sh).
 * Customer data is read from the file at run time and never stored in the repo.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { isValidPhone, normalizePhone } from "../src/modules/customers/phone";
import { DEMO_STAFF, importRefusals } from "./guards";

// ---------- minimal .xlsx reader (zip + sheet XML) ----------

function unzip(buf: Buffer): Map<string, Buffer> {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not an xlsx/zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    files.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unescape = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function readSheets(path: string): Record<string, Record<string, string>[]> {
  const files = unzip(readFileSync(path));
  const text = (n: string) => files.get(n)?.toString("utf8") ?? "";
  const shared = [...text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    unescape([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")),
  );
  const rels = Object.fromEntries(
    [...text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]),
  );
  const out: Record<string, Record<string, string>[]> = {};
  for (const s of text("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const xml = text(`xl/${rels[s[2]].replace(/^\/?xl\//, "")}`);
    const rows: Record<string, string>[] = [];
    for (const r of xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: Record<string, string> = {};
      for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = /t="(\w+)"/.exec(c[2])?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(c[3] ?? "")?.[1] ?? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c[3] ?? "")?.[1] ?? "";
        cells[c[1]] = unescape(type === "s" ? shared[Number(v)] : v);
      }
      rows.push(cells);
    }
    const header = rows.shift() ?? {};
    out[unescape(s[1])] = rows.map((cells) =>
      Object.fromEntries(Object.entries(header).map(([col, h]) => [h.trim(), clean(cells[col])])),
    );
  }
  return out;
}

/** Trim, collapse runs of spaces, and tidy "( x )" to "(x)". */
function clean(s: string | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

// ---------- stock mapping (keyed by the Malayalam item name as written in the sheet) ----------

const CATEGORIES = {
  motors: { name: "Motors & Pumps", nameMl: "മോട്ടോറുകളും പമ്പുകളും" },
  power: { name: "Power Tools", nameMl: "പവർ ടൂളുകൾ" },
  electrical: { name: "Generators & Electricals", nameMl: "ജനറേറ്ററും ഇലക്ട്രിക്കലും" },
  ladders: { name: "Ladders & Scaffolding", nameMl: "ലാഡറും സപ്പോർട്ടും" },
  lifting: { name: "Lifting, Ropes & Belts", nameMl: "പുള്ളി, കയർ, ബെൽറ്റ്" },
  hand: { name: "Hand Tools", nameMl: "കൈ ഉപകരണങ്ങൾ" },
  other: { name: "Other", nameMl: "മറ്റുള്ളവ" },
} as const;
type Cat = keyof typeof CATEGORIES;

/** [category, English name to use (null = keep the sheet's)]. Every Shop/Godown item must appear here. */
const ITEMS: Record<string, [Cat, string | null]> = {
  "സപ്പോർട്ടിങ് ചെറുത്": ["ladders", null],
  "സപ്പോർട്ടിങ് വലുത്": ["ladders", null],
  "സ്റ്റാൻഡ്": ["ladders", null],
  "കുതിര": ["ladders", "Kuthira (trestle)"],
  "അർബാന": ["other", "Wheelbarrow (Arbana)"],
  "ആണിപ്പാര മിക്സഡ്": ["hand", null],
  "ഹാമർ വലുത്": ["hand", null],
  "ഉരസി പലക - 5": ["hand", null],
  "ചട്ടുകം - 5": ["hand", "Trowel - 5"],
  "കട്ടർ വലുത്": ["power", null],
  "കട്ടർ ചെറുത്": ["power", null],
  "ഗ്രൈൻഡർ വലുത്": ["power", null],
  "ഗ്രൈൻഡർ ചെറുത്": ["power", null],
  "ഇൽട്ടി": ["power", "Hilti"],
  "ഇൽട്ടി ഓപ്ഷൻ": ["power", "Hilti Option"],
  "പുട്ടി മിക്സർ": ["power", null],
  "പേപ്പർ മെഷീൻ": ["power", "Paper machine"],
  "ഇസ്തിരിപ്പെട്ടി": ["electrical", "Iron box"],
  "മരം മുറി മഴു ചെറുത്": ["hand", null],
  "കൈ മഴു ചെറുത്": ["hand", null],
  "വേര് മഴു": ["hand", null],
  "വിറക് മഴു": ["hand", null],
  "കുഴിപ്പാര": ["hand", "Crowbar (Kuzhippara)"],
  "പാര വലുത്": ["hand", null],
  "കംന്താരി വലുത്": ["hand", "Kanthari - Big"],
  "കൈക്കോട്ട്": ["hand", "Kaikkottu (spade)"],
  "അണ്ണൻ കൈക്കോട്ട്": ["hand", "Annan kaikkottu"],
  "ഇടിമുട്ടി": ["hand", "Rammer (Idimutti)"],
  "ഷാവോൽ": ["hand", "Shovel"],
  "മുള്ള് കൈക്കോട്ട്": ["hand", "Fork spade (Mullu kaikkottu)"],
  "ലാഡർ 6 അടി": ["ladders", null],
  "ലാഡർ 7 അടി": ["ladders", null],
  "ലാഡർ 5 അടി": ["ladders", null],
  "ലാഡർ 8 അടി": ["ladders", null],
  "ഇരുമ്പ് ലാഡർ": ["ladders", "Iron ladder"],
  "പിക്കാസ്": ["hand", null],
  "മടാസ്": ["hand", null],
  "കൊട്ട": ["hand", "Basket"],
  "കാർവാഷർ 6": ["motors", "Car washer 6"],
  "കാർവാഷർ 5": ["motors", "Car washer 5"],
  "ചുറ്റിക": ["hand", null],
  "കുത്തു മഴു": ["hand", "Kuthu axe"],
  "കൈ ഹാമർ": ["hand", null],
  "ജിസിൽ": ["hand", null],
  "അരിവാൾ": ["hand", null],
  "റൂട്ടർ": ["power", null],
  "കുംങ്കി പാര": ["hand", "Crowbar (Kunki para)"],
  "വെൽഡിംഗ് സെറ്റ്": ["power", "Welding set"],
  "മടാസ് വലുത്": ["hand", null],
  "സിംഗിൾ പുള്ളി ചെറുത്": ["lifting", "Single Pulley - Small"],
  "സിംഗിൾ പുള്ളി വലുത്": ["lifting", "Single Pulley - Big"],
  "ഡബിൾ പുള്ളി ചെറുത്": ["lifting", "Double Pulley - Small"],
  "ഡബിൾ പുള്ളി വലുത്": ["lifting", "Double Pulley - Big"],
  "ട്രിപ്പിൾ പുള്ളി വലുത്": ["lifting", "Triple Pulley - Big"],
  "ട്രിപ്പിൾ പുള്ളി ചെറുത്": ["lifting", "Triple Pulley - Small"],
  "സപ്പോർട്ട് ലൈറ്റ്": ["electrical", null],
  "ബൾബ്": ["electrical", null],
  "5 Kg": ["power", null],
  "7 Kg": ["power", null],
  "10 Kg": ["power", null],
  "16 Kg": ["power", null],
  "3 Kg": ["power", null],
  "ജാക്കി": ["lifting", null],
  "മുക്കാലി ചെറുത്": ["lifting", "Mukkali (tripod) - Small"],
  "കോണി": ["ladders", "Ladder (Koni)"],
  "ചാനൽ": ["ladders", null],
  "വീൽ സെറ്റ്": ["lifting", null],
  "ചെയിൻ ബ്ലോക്ക്": ["lifting", null],
  "കട്ട് ഓഫ്": ["power", "Cut-off machine"],
  "കയർ (50 MTR)": ["lifting", null],
  "ജനറേറ്റർ 3000 KV": ["electrical", null],
  "1 H.P മോട്ടോർ (F.W-1)": ["motors", null],
  "1½ H.P F.W Motor": ["motors", null],
  "1½ H.P വെള്ളം": ["motors", "1.5 HP Water motor"],
  "2 H.P F.W Motor": ["motors", null],
  "2 H.P വെള്ളം": ["motors", "2 HP Water motor"],
  "2 H.P കുറ്റി മോട്ടോർ": ["motors", "2 HP Kutti motor"],
  "3 H.P വെള്ളം": ["motors", "3 HP Water motor"],
  "3 H.P F.W": ["motors", "3 HP F.W Motor"],
  "3 H.P 3 Face": ["motors", "3 HP 3 Phase Motor"],
  "5 H.P": ["motors", "5 HP Motor"],
  "പെട്രോൾ മോട്ടോർ 3 H.P": ["motors", "Petrol motor 3 HP"],
  "ഉഷ ഡീസൽ മോട്ടോർ": ["motors", "Usha diesel motor"],
  "കംപ്രസർ ചെറുത്": ["motors", "Compressor - Small"],
  "വാക്കാം ക്ലീനര് വലുത്": ["electrical", "Vacuum cleaner - Big"],
  "ചെയിൻ സോ": ["power", null],
  "വൈബ്രേറ്റർ": ["power", null],
  "സെല്ഫ് ഡ്രിൽ": ["power", "Self drill"],
  "കട്ടിംഗ് ടോർച്ച്": ["power", "Cutting torch"],
  "ടാർപ്പായ": ["other", null],
  "പൈപ്പ് വലുത്": ["ladders", null],
  "പൈപ്പ് ചെറുത്": ["ladders", null],
  "5 HP പെട്രോൾ മോട്ടോർ": ["motors", "5 HP Petrol motor"],
  "1½ HP പെട്രോൾ മോട്ടോർ": ["motors", "1.5 HP Petrol motor"],
  "സേഫ്റ്റി ബെൽറ്റ്": ["lifting", null],
  "ലോഡിങ് ബെൽറ്റ് - Small": ["lifting", "Loading Belt - Small"],
  "ലോഡിങ് ബെൽറ്റ് - Medium": ["lifting", "Loading Belt - Medium"],
  "ലോഡിങ് ബെൽറ്റ് - Large": ["lifting", "Loading Belt - Large"],
  "കയർ - Small": ["lifting", null],
  "കയർ - Medium": ["lifting", null],
  "കയർ - Large": ["lifting", null],
  "മരം മുറി ചെയിൻ സോ": ["power", null],
  "ബ്ലോവർ": ["electrical", null],
  "ഹീറ്റർ": ["electrical", null],
  "കാടുവെട്ട് മെഷീൻ": ["power", null],
  "പെഡൽ ഫാൻ": ["electrical", "Pedestal fan"],
  // Godown-only items
  "ഇടിക്കട്ടി": ["hand", "Rammer (Idikkatti)"],
  "വീതി വാൾ": ["hand", null],
  "ചിന്ന വാൾ": ["hand", null],
  "പഴയ പിക്കാസ്": ["hand", null],
  "പഴയ മടാസ്": ["hand", null],
  "പഴയ കൈക്കോട്ട്": ["hand", "Old kaikkottu (spade)"],
  "പഴയ (അവ്യക്തം)": ["hand", "Old (unclear)"],
};

/** Godown rows whose stock belongs to a Shop item (Malayalam name → Shop item's Malayalam name). */
const GODOWN_MERGE: Record<string, string> = {
  "കംന്താരി": "കംന്താരി വലുത്",
  "പാര വലുത്": "പാര വലുത്",
  "കൈക്കോട്ട്": "കൈക്കോട്ട്",
  "അണ്ണൻ": "അണ്ണൻ കൈക്കോട്ട്",
  "മടാസ്": "മടാസ്",
  "പിക്കാസ്": "പിക്കാസ്",
};

/** Summary rows, not items. */
const SKIP_ITEMS = new Set(["ഗ്രൈൻഡർ മൊത്തം"]);

// ---------- build the import plan ----------

type PlannedProduct = { nameMl: string; name: string; cat: Cat; rate: number; shop: number; godown: number };
type PlannedCustomer = {
  sl: string; name: string; nameMl: string | null; work: string | null;
  phone: string; altPhone: string | null; address: string | null;
};

function plan(path: string) {
  const sheets = readSheets(path);
  const problems: string[] = [];

  // Stock
  const products = new Map<string, PlannedProduct>();
  const godownRows: Record<string, string>[] = [];
  for (const r of sheets["Stock"] ?? []) {
    const ml = r["Item Name (Malayalam)"];
    if (!ml) continue;
    if (SKIP_ITEMS.has(ml)) continue;
    if (r["Location"] === "Godown") { godownRows.push(r); continue; }
    const map = ITEMS[ml];
    if (!map) { problems.push(`Stock: no mapping for "${ml}"`); continue; }
    if (products.has(ml)) { problems.push(`Stock: "${ml}" appears twice`); continue; }
    products.set(ml, {
      nameMl: ml,
      name: map[1] ?? (r["Item Name (English)"] || ml),
      cat: map[0],
      rate: Number(r["Rate (Rs)"] || 0),
      shop: Number(r["Quantity"] || 0),
      godown: 0,
    });
  }
  for (const r of godownRows) {
    const ml = r["Item Name (Malayalam)"];
    const qty = Number(r["Quantity"] || 0);
    const target = GODOWN_MERGE[ml];
    if (target) {
      const p = products.get(target);
      if (!p) { problems.push(`Godown: merge target "${target}" missing`); continue; }
      p.godown += qty;
      continue;
    }
    const map = ITEMS[ml];
    if (!map) { problems.push(`Godown: no mapping for "${ml}"`); continue; }
    products.set(ml, { nameMl: ml, name: map[1] ?? (r["Item Name (English)"] || ml), cat: map[0], rate: Number(r["Rate (Rs)"] || 0), shop: 0, godown: qty });
  }
  const ready = [...products.values()].filter((p) => p.rate > 0);
  const held = [...products.values()].filter((p) => !(p.rate > 0));

  // Customers: merge exact repeats (same name + same phone), keeping the fuller details.
  const customers: PlannedCustomer[] = [];
  const merged: string[] = [];
  for (const r of sheets["Customers"] ?? []) {
    const nameEn = r["Name (English)"];
    const nameMl = r["Name (Malayalam)"] || null;
    if (!nameEn && !nameMl) continue;
    const phone = normalizePhone(r["Phone 1"]);
    const alt = r["Phone 2"] ? normalizePhone(r["Phone 2"]) : null;
    if (!isValidPhone(phone)) { problems.push(`Customer ${r["Sl No"]} ${nameEn}: bad phone "${r["Phone 1"]}"`); continue; }
    const c: PlannedCustomer = {
      sl: r["Sl No"],
      name: nameEn || nameMl!,
      nameMl,
      work: r["Work / Business"] || null,
      phone,
      altPhone: alt && isValidPhone(alt) && alt !== phone ? alt : null,
      address: r["Area (English)"] || r["Address (Malayalam)"] || null,
    };
    const same = customers.find((x) => x.phone === c.phone && x.name.toLowerCase() === c.name.toLowerCase());
    if (same) {
      same.work ??= c.work;
      same.altPhone ??= c.altPhone;
      same.address ??= c.address;
      merged.push(`#${c.sl} → #${same.sl} ${c.name}`);
      continue;
    }
    customers.push(c);
  }
  return { ready, held, customers, merged, problems };
}

// ---------- run ----------

async function main() {
  const [path, flag, ...rest] = process.argv.slice(2);
  const confirmedDatabase = rest.find((a) => a.startsWith("--database="))?.slice("--database=".length);
  if (!path || !["--dry-run", "--confirm"].includes(flag ?? "")) {
    throw new Error('Usage: tsx scripts/import-excel.ts "<file.xlsx>" --dry-run | --confirm --database=<name>');
  }
  const p = plan(path);
  const dbName = new URL(process.env.DATABASE_URL!).pathname.slice(1);

  console.log(`Database: ${dbName}`);
  console.log(`Customers to import: ${p.customers.length} (merged repeats: ${p.merged.join("; ") || "none"})`);
  console.log(`Products to import: ${p.ready.length}, total units ${p.ready.reduce((s, x) => s + x.shop + x.godown, 0)}`);
  for (const [key, c] of Object.entries(CATEGORIES)) {
    const n = p.ready.filter((x) => x.cat === key).length;
    if (n) console.log(`  ${c.name}: ${n}`);
  }
  console.log(`Held back (no rate): ${p.held.map((x) => `${x.name} ×${x.shop + x.godown}`).join(", ") || "none"}`);
  if (p.problems.length) {
    console.log("Problems:\n  " + p.problems.join("\n  "));
    throw new Error("Fix the problems above first; nothing was changed.");
  }

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    const refusals = importRefusals({
      database: dbName,
      confirmedDatabase,
      customers: await db.customer.count(),
      products: await db.product.count(),
      orders: await db.rentalOrder.count(),
      payments: await db.payment.count(),
      earlierImports: await db.auditLog.count({ where: { action: "DATA_IMPORT" } }),
      activeDemoUsers: await db.user.count({ where: { ...DEMO_STAFF, isActive: true } }),
    });
    if (refusals.length) console.log("Will refuse to import:\n  " + refusals.join("\n  "));
    if (flag === "--dry-run") return;
    if (refusals.length) throw new Error("Nothing was changed.");

    const admin = await db.user.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { id: "asc" } });
    if (!admin) throw new Error("No active admin user to record the import against.");

    await db.$transaction(
      async (tx) => {
        // Wipe business data; ids restart at 1 so customer numbers start fresh.
        await tx.$executeRawUnsafe(`TRUNCATE TABLE
          payments, invoice_lines, invoices, return_lines, returns, issue_lines, issues, rental_orders,
          stock_movements, product_units, products, categories, customers, number_sequences
          RESTART IDENTITY`);

        const catIds = new Map<Cat, number>();
        for (const [key, c] of Object.entries(CATEGORIES) as [Cat, (typeof CATEGORIES)[Cat]][]) {
          if (!p.ready.some((x) => x.cat === key)) continue;
          catIds.set(key, (await tx.category.create({ data: c })).id);
        }

        for (const x of p.ready) {
          const qty = x.shop + x.godown;
          const product = await tx.product.create({
            data: {
              categoryId: catIds.get(x.cat)!,
              name: x.name,
              nameMl: x.nameMl,
              tracking: "QUANTITY",
              dailyRate: x.rate,
              qtyOwned: qty,
              description: x.godown > 0 ? `Shop ${x.shop}, Godown ${x.godown}` : null,
            },
          });
          if (qty > 0) {
            await tx.stockMovement.create({
              data: { productId: product.id, type: "OPENING", deltaOwned: qty, deltaRepair: 0, reason: "Opening stock (Excel import)", createdById: admin.id },
            });
          }
        }

        for (const c of p.customers) {
          const { sl: _sl, ...data } = c;
          await tx.customer.create({ data: { ...data, createdById: admin.id } });
        }

        await tx.auditLog.create({
          data: {
            actorId: admin.id,
            action: "DATA_IMPORT",
            entity: "system",
            reason: "Go-live: replaced demo data with Customers and Stock.xlsx",
            summary: {
              customers: p.customers.length,
              products: p.ready.length,
              units: p.ready.reduce((s, x) => s + x.shop + x.godown, 0),
              heldNoRate: p.held.map((x) => x.nameMl),
            },
          },
        });
      },
      { timeout: 120_000 },
    );
    console.log("✔ Import done.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
