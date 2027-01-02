import { expect, test, type Page } from "@playwright/test";

// Runs after returns.spec (alphabetical, one worker) and uses its orders:
//   ORD-0001: 16 Steel props (₹10/day) and Generator G5-001 (₹1,500/day) still out, all issued today;
//               4 props came back good today.
//   ORD-0002: everything back — 10 props for 3 days = ₹300.00.
test.describe.configure({ mode: "serial" });

async function login(page: Page, username: string, password: string, home: RegExp) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(home);
}
const asAdmin = (page: Page) => login(page, "manager", "manager-pass", /\/dashboard$/);
const asStaff = (page: Page) => login(page, "counter", "counter-pass", /\/orders$/);
const main = (page: Page) => page.locator("main");
const ok = (page: Page, text: string) => expect(page.locator("p[role=status]").filter({ hasText: text })).toBeVisible();
const fail = (page: Page, text: string) => expect(page.locator("p[role=alert]").filter({ hasText: text })).toBeVisible();

function daysAgo(n: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

async function openOrder(page: Page, no: string) {
  await page.goto(`/orders?status=all&q=${no}`);
  await main(page).getByRole("link", { name: new RegExp(`ORD-${no.padStart(4, "0")}$`) }).click();
}

test("the running statement shows rent so far, with rent on items still out counted to today", async ({ page }) => {
  await asStaff(page);
  await openOrder(page, "1");
  const s = page.getByTestId("statement");
  await expect(s).toContainText("Steel prop 3 m × 16");
  await expect(s).toContainText("16 × ₹10.00 × 1 day = ₹160.00");
  await expect(s).toContainText("1 × ₹1,500.00 × 1 day = ₹1,500.00");
  await expect(page.getByTestId("statement-totals")).toContainText("Total so far₹1,700.00"); // 160 + 1500 + 40 returned
  // Items are still out, so there is no final invoice yet.
  await expect(page.getByRole("button", { name: "Generate final invoice" })).toHaveCount(0);
});

test("the last return finalized the charges by itself; there is no invoice step", async ({ page }) => {
  await asStaff(page);
  await openOrder(page, "2");
  await expect(page.getByTestId("closed-notice")).toContainText("Final charges: ₹300.00");
  await expect(page.getByTestId("order-progress")).toContainText("Settled");
  await expect(page.getByRole("link", { name: "Record return" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Finalise charges" })).toHaveCount(0);
  await expect(page.getByText(/invoice/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Apply discount" })).toHaveCount(0); // admin only
});

test("admin gives a discount and can replace it; limits are checked", async ({ page }) => {
  await asAdmin(page);
  await openOrder(page, "2");
  await page.getByLabel("Discount (₹)").fill("300.01");
  await page.getByLabel("Reason for the discount").fill("Too much");
  await page.getByRole("button", { name: "Apply discount" }).click();
  await fail(page, "The discount can't be more than ₹300.00");

  await page.getByLabel("Discount (₹)").fill("50");
  await page.getByLabel("Reason for the discount").fill("Regular customer");
  await page.getByRole("button", { name: "Apply discount" }).click();
  await ok(page, "Discount updated");
  await expect(page.getByTestId("closed-notice")).toContainText("Final charges: ₹250.00");
  await expect(page.getByTestId("money-summary")).toContainText("Discount− ₹50.00");
  await expect(main(page)).toContainText("DISCOUNT");
});

test("voiding a return re-opens a settled order, and the next return finalizes it again", async ({ page }) => {
  await asAdmin(page);
  await openOrder(page, "2");
  await page.getByLabel("Return", { exact: true }).selectOption({ index: 0 });
  await page.getByLabel("Reason", { exact: true }).first().fill("Return date was wrong");
  await page.getByRole("button", { name: "Void return" }).click();
  await expect(page.getByTestId("closed-notice")).toHaveCount(0);
  await expect(page.getByTestId("items-out")).toContainText("Steel prop");

  // Record it again, on the right date: the order settles by itself.
  await page.getByRole("link", { name: "Record return" }).click();
  await page.getByRole("button", { name: "Return all" }).click();
  await page.getByLabel("Return date").fill(daysAgo(1));
  await page.getByRole("button", { name: "Confirm return" }).click();
  await expect(page.getByTestId("closed-notice")).toContainText("Final charges: ₹300.00");
});
