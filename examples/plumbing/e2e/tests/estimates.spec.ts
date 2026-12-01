import { expect, test } from "@playwright/test";
import { openDialog, ownerEmail, signInByLink } from "./helpers";

// Round one end to end: a service in the price book, a customer with a property, an estimate for it
// with a price-book line, sent, then accepted. Names carry the time so a rerun on one database is new.
test("the owner prices a job for a new customer and the customer accepts it", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const service = `Water heater flush ${stamp}`;
  const customer = `Pat Lee ${stamp}`;
  const nav = page.getByRole("navigation", { name: "Main" });

  await page.goto("/");
  await signInByLink(page, request, ownerEmail);

  await nav.getByRole("link", { name: "Price book" }).click();
  const addService = await openDialog(page, "New service", "Add a service");
  await addService.getByLabel("Name").fill(service);
  await addService.getByLabel("Price").fill("200");
  await addService.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  await nav.getByRole("link", { name: "Customers" }).click();
  const addCustomer = await openDialog(page, "New customer", "Add a customer");
  await addCustomer.getByLabel("Name").fill(customer);
  await addCustomer.getByLabel("Property address").fill("7 Birch Ln");
  await addCustomer.getByLabel("City").fill("Dublin");
  await addCustomer.getByLabel("Postal code").fill("43017");
  await addCustomer.getByRole("button", { name: "Add customer" }).click();

  await page.getByRole("cell", { name: customer }).click();
  await expect(page.getByRole("heading", { name: customer })).toBeVisible();
  const start = await openDialog(page, "New estimate", "Start an estimate");
  await start.getByLabel("Property").selectOption({ label: "7 Birch Ln, Dublin" });
  await start.getByRole("button", { name: "Start estimate" }).click();

  await expect(page).toHaveURL(/\/estimates\/[^/]+$/);
  await expect(page.getByRole("heading", { name: /^Estimate \d+$/ })).toBeVisible();
  const addLine = await openDialog(page, "Add service", "Add a service from the price book");
  await addLine.getByLabel("Service").selectOption({ label: `${service} ($200.00)` });
  await addLine.getByRole("button", { name: "Add line" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();
  // TAX_RATE is 7.25 in run.sh: $200.00 and $14.50 tax.
  await expect(page.getByText("$214.50")).toBeVisible();

  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add service" })).toHaveCount(0);

  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Estimate accepted")).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await expect(page.getByText("Accepted", { exact: true })).toBeVisible();

  // The dashboard counts it as won this month, in its chart and the table a screen reader reads.
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
  const won = page.getByText("Won, last 6 months").locator("xpath=..");
  await expect(won).not.toHaveText(/\$0\.00/);
});
