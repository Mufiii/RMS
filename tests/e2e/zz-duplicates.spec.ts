import { expect, test } from "@playwright/test";

// Runs last: it opens its own order, so no other spec depends on what it leaves behind.
test("a form sent twice records one payment; the same amount entered again records a second", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("manager");
  await page.getByLabel("Password").fill("manager-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/orders/new?customer=1");
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page).toHaveURL(/\/orders\/\d+/);
  const orderPath = new URL(page.url()).pathname;

  const amount = page.getByLabel("Amount (₹)");
  const save = page.getByRole("button", { name: "Save and print receipt" });
  await amount.fill("55");
  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().includes(orderPath));
  await save.click();
  await expect(page).toHaveURL(/saved=payment&receipt=\d+/);
  const first = new URL(page.url()).searchParams.get("receipt");

  // The browser sends the very same submission again, as after a lost response.
  const replay = await page.request.fetch(await sent, { maxRedirects: 0 });
  expect(replay.status()).toBeLessThan(400);
  await page.goto(orderPath);
  // The admin's void list has one option per active payment.
  await expect(page.getByLabel("Payment", { exact: true }).locator("option")).toHaveCount(1);

  // Typed in again on the refreshed page, the same amount is a new payment.
  await amount.fill("55");
  await save.click();
  await expect(page).toHaveURL(/saved=payment&receipt=\d+/);
  expect(new URL(page.url()).searchParams.get("receipt")).not.toBe(first);
});
