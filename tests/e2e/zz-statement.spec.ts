import { expect, test } from "@playwright/test";
import ml from "../../src/i18n/messages/ml.json";

// Runs last: it opens its own order, so no other spec depends on what it leaves behind.
test("a statement with more paid than charged shows the excess, not a negative balance", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("counter");
  await page.getByLabel("Password").fill("counter-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/orders$/);

  await page.goto("/orders/new?customer=1");
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page).toHaveURL(/\/orders\/\d+/);
  const orderId = new URL(page.url()).pathname.split("/").pop();
  const slip = page.locator("main.slip");

  // Nothing charged and nothing paid: still an ordinary zero balance.
  await page.goto(`/print/statement/${orderId}`);
  await expect(slip.locator(".due")).toContainText(ml.print.balance);
  await expect(slip).not.toContainText(ml.print.excessPaid);

  await page.goto(`/orders/${orderId}`);
  await page.getByLabel("Amount (₹)").fill("75");
  await page.getByRole("button", { name: "Save and print receipt" }).click();
  await expect(page).toHaveURL(/saved=payment&receipt=\d+/);

  await page.goto(`/print/statement/${orderId}`);
  await expect(slip.locator(".due")).toContainText(ml.print.excessPaid);
  await expect(slip.locator(".due")).toContainText("₹75.00");
  await expect(slip).not.toContainText(/[-−]\s?₹75/);
});
