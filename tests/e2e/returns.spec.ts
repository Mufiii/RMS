import { expect, test, type Page } from "@playwright/test";

// Runs after rentals.spec (alphabetical, one worker) and uses its orders:
//   ORD-0001 (Ravi Kumar): Steel prop × 20 and Generator G5-001, issued today
//   ORD-0002 (Ravi's brother): Steel prop × 10, issued 3 days ago (backdated), ₹10/day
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
const line = (page: Page, label: string) => page.getByTestId("return-lines").locator("li").filter({ hasText: label });
const history = (page: Page) => page.getByTestId("returns-history");
const popup = (page: Page) => page.getByRole("dialog");
const openReturn = (page: Page) => page.getByRole("link", { name: "Record return" }).click();
const returning = (page: Page, label: string) => line(page, label).getByLabel(/Returning quantity/);
const confirm = (page: Page) => page.getByRole("button", { name: "Confirm return" }).click();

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

test("staff record a mixed return: good, damaged (charged) and lost (charged), plus a damaged generator", async ({ page }) => {
  await asStaff(page);
  await openOrder(page, "1");
  await expect(popup(page)).toHaveCount(0); // nothing on the page until asked for
  await openReturn(page);
  await expect(popup(page)).toContainText("21 pieces outstanding");
  await expect(page.getByLabel("Return date")).toHaveCount(0); // staff can't backdate
  await expect(page.getByRole("button", { name: "Confirm return" })).toBeDisabled();

  const props = line(page, "Steel prop 3 m");
  await returning(page, "Steel prop 3 m").fill("16");
  await expect(props.getByLabel("Damaged", { exact: true })).toHaveCount(0); // good unless said otherwise
  await page.getByLabel("Report damaged or lost items").check();
  await props.getByLabel("Damaged", { exact: true }).fill("3");
  await props.getByLabel(/Damage charge/).fill("150");
  await props.getByLabel(/What is damaged/).fill("Bent");
  await props.getByLabel("Lost", { exact: true }).fill("1");
  await props.getByLabel(/Loss charge/).fill("800");
  await props.getByLabel(/Note on the loss/).fill("Missing at site");
  const gen = line(page, "Generator 5 kVA G5-001");
  await gen.getByRole("button", { name: /One more/ }).click();
  await gen.getByLabel("Damaged", { exact: true }).check();
  await gen.getByLabel(/What is damaged/).fill("Starter broken");
  await expect(page.getByTestId("return-summary")).toContainText("17 of 21");
  await confirm(page);

  await ok(page, "Return recorded");
  await expect(popup(page)).toHaveCount(0);
  await expect(page.getByTestId("items-out").locator("li")).toHaveCount(1);
  await expect(page.getByTestId("items-out")).toContainText("Out: 4");
  await expect(history(page)).toContainText("Steel prop 3 m × 12");
  await expect(history(page)).toContainText("1 day · rent ₹120.00"); // 12 × ₹10 × 1 day
  await expect(history(page)).toContainText("charge ₹150.00");
  await expect(history(page)).toContainText("“Missing at site”");
  await expect(history(page)).toContainText("Generator 5 kVA G5-001");
});

test("neither the popup nor the server allows returning more than is out", async ({ page }) => {
  await asStaff(page);
  await page.goto("/orders?status=all&q=1");
  // The shortcut in the orders list lands straight in the popup.
  await main(page).getByRole("button", { name: "Actions for order ORD-0001" }).click();
  await page.getByRole("menuitem", { name: "Record return" }).click();
  await returning(page, "Steel prop 3 m").fill("5");
  await expect(returning(page, "Steel prop 3 m")).toHaveValue("4");
  // Bypass the popup (edit the posted field) to prove the server checks too.
  await popup(page)
    .locator('input[name="entries"]')
    .evaluate((el: HTMLInputElement) => {
      el.value = el.value.replace('"good":4', '"good":5');
    });
  await confirm(page);
  await fail(page, "Only 4 of Steel prop 3 m are out");

  // Closing and reopening starts clean.
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await openReturn(page);
  await expect(returning(page, "Steel prop 3 m")).toHaveValue("0");
  await expect(popup(page).getByRole("alert")).toHaveCount(0);
});

test("stock moved: damaged to repair, lost written off, generator under repair", async ({ page }) => {
  await asStaff(page);
  await page.goto("/products");
  await main(page).getByRole("link", { name: /Steel prop 3 m/ }).click();
  // Before: owned 95, out 30, repair 10. Returned 12 good + 3 damaged + 1 lost.
  await expect(main(page).getByText("Returned damaged").first()).toBeVisible();
  await expect(main(page).getByText("Lost on rental").first()).toBeVisible();
  await page.goto("/products?q=G5-001");
  await main(page).getByRole("link", { name: /Generator 5 kVA/ }).click();
  await expect(main(page).locator("li").filter({ hasText: "G5-001" }).first()).toContainText("Under repair");
});

test("'Return all' finishes the order and the next step changes", async ({ page }) => {
  await asStaff(page);
  await openOrder(page, "1");
  await openReturn(page);
  await page.getByRole("button", { name: "Return all" }).click();
  await expect(returning(page, "Steel prop 3 m")).toHaveValue("4");
  await expect(page.getByTestId("return-summary")).toContainText("4 of 4");
  await confirm(page);
  // No invoice step: the last return finalizes the charges.
  await expect(page.getByTestId("closed-notice")).toContainText("All items returned. Final charges:");
  await expect(page.getByRole("link", { name: "Record return" })).toHaveCount(0);
  await expect(page.getByTestId("order-progress")).toContainText("Returned");
});

test("admin voids a wrong return: items go back out and stock is reversed", async ({ page }) => {
  await asAdmin(page);
  await openOrder(page, "1");
  // A refused void must keep the chosen record, not jump back to the first one.
  const chosen = page.getByLabel("Return", { exact: true });
  await chosen.selectOption({ index: 1 });
  const value = await chosen.inputValue();
  await page.getByLabel("Reason", { exact: true }).first().fill("   ");
  await page.getByRole("button", { name: "Void return" }).click();
  await expect(page.getByText("Please enter a reason (at least 3 characters)")).toBeVisible();
  await expect(chosen).toHaveValue(value);
  await page.getByLabel("Return", { exact: true }).selectOption({ index: 0 }); // the first (mixed) return
  await page.getByLabel("Reason", { exact: true }).first().fill("Counted wrongly");
  await page.getByRole("button", { name: "Void return" }).click();
  await ok(page, "Return voided");
  await expect(page.getByText("Everything on this order has been returned")).toHaveCount(0);
  await expect(page.getByTestId("items-out")).toContainText("Out: 16");
  await expect(page.getByTestId("items-out")).toContainText("G5-001");
  await expect(history(page)).toContainText("Voided by Shop Manager: “Counted wrongly”");
});

test("admin records a backdated return; rent counts the right days; not before the issue date", async ({ page }) => {
  await asAdmin(page);
  await openOrder(page, "2");
  await openReturn(page);

  await returning(page, "Steel prop 3 m").fill("10");
  await page.getByLabel("Return date").fill(daysAgo(4));
  await confirm(page);
  await fail(page, "was issued on");

  // A refused return keeps what was entered.
  await expect(returning(page, "Steel prop 3 m")).toHaveValue("10");
  await page.getByLabel("Return date").fill(daysAgo(1));
  await confirm(page);
  await ok(page, "Return recorded");
  await expect(page.getByTestId("closed-notice")).toContainText("Final charges: ₹300.00");
  // Issued 3 days ago, returned yesterday → 3 calendar days inclusive: 10 × ₹10 × 3.
  await expect(history(page)).toContainText("3 days · rent ₹300.00");
  await expect(history(page)).toContainText("backdated");
});

test("stock check agrees after returns and a voided return", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/products/reconcile");
  await expect(page.getByText("All 2 products agree with their history.")).toBeVisible();
});
