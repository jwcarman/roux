import { expect, test } from "@playwright/test";
import {
  choose,
  bounce,
  inboxSnapshot,
  nextCustomerLink,
  openDialog,
  openLink,
  ownerEmail,
  signInByLink,
} from "./helpers";

// Rounds one and five end to end: a service in the price book, a customer with a property, an estimate for
// it with a price-book line, sent by email; the customer opens the link, signed out, and accepts it with
// their name. Names carry the time so a rerun on one database is new.
test("the owner prices a job for a new customer and the customer accepts it from the email", async ({
  browser,
  page,
  request,
}) => {
  const stamp = Date.now();
  const service = `Water heater flush ${stamp}`;
  const customer = `Pat Lee ${stamp}`;
  const customerEmail = `pat-${stamp}@example.test`;
  const nav = page.getByRole("navigation", { name: "Main" });

  await page.goto("/");
  await signInByLink(page, request, ownerEmail);

  await nav.getByRole("link", { name: "Price book" }).click();
  const addService = await openDialog(page, "New service", "Add a service");
  await addService
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(service);
  await addService
    .getByRole("textbox", { name: "Price", exact: true })
    .fill("200");
  await addService.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  await nav.getByRole("link", { name: "Customers" }).click();
  const addCustomer = await openDialog(page, "New customer", "Add a customer");
  await addCustomer
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(customer);
  await addCustomer
    .getByRole("textbox", { name: "Email", exact: true })
    .fill(customerEmail);
  await addCustomer
    .getByRole("textbox", { name: "Property address", exact: true })
    .fill("7 Birch Ln");
  await addCustomer
    .getByRole("textbox", { name: "City", exact: true })
    .fill("Dublin");
  await addCustomer
    .getByRole("textbox", { name: "Postal code", exact: true })
    .fill("43017");
  await addCustomer.getByRole("button", { name: "Add customer" }).click();

  await page.getByRole("cell", { name: customer }).click();
  await expect(page.getByRole("heading", { name: customer })).toBeVisible();
  const start = await openDialog(page, "New estimate", "Start an estimate");
  await choose(start, "Property", "7 Birch Ln, Dublin");
  await start.getByRole("button", { name: "Start estimate" }).click();

  await expect(page).toHaveURL(/\/estimates\/[^/]+$/);
  await expect(
    page.getByRole("heading", { name: /^Estimate \d+$/ }),
  ).toBeVisible();
  const addLine = await openDialog(
    page,
    "Add service",
    "Add a service from the price book",
  );
  await choose(addLine, "Service", `${service} ($200.00)`);
  await addLine.getByRole("button", { name: "Add line" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();
  // TAX_RATE is 7.25 in run.sh: $200.00 and $14.50 tax.
  await expect(page.getByText("$214.50")).toBeVisible();

  const seen = await inboxSnapshot(request, customerEmail);
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByRole("button", { name: "Send again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add service" })).toHaveCount(
    0,
  );

  // The customer, signed out in a browser of their own, opens the link in the email and accepts.
  const link = await nextCustomerLink(request, customerEmail, seen, "estimate");
  const customerBrowser = await browser.newContext();
  const customerPage = await customerBrowser.newPage();
  await openLink(customerPage, link);
  await expect(
    customerPage.getByRole("heading", { name: /^Estimate \d+$/ }),
  ).toBeVisible();
  await expect(customerPage.getByText("$214.50")).toBeVisible();
  await customerPage.getByRole("button", { name: "Accept" }).click();
  const accepting = customerPage.getByRole("dialog", {
    name: "Accept this estimate",
  });
  await accepting
    .getByRole("textbox", { name: "Your name", exact: true })
    .fill(customer);
  await accepting.getByRole("button", { name: "Accept estimate" }).click();
  await expect(
    customerPage.getByText("Accepted", { exact: true }),
  ).toBeVisible();
  await expect(
    customerPage.getByRole("button", { name: "Accept" }),
  ).toHaveCount(0);
  await customerBrowser.close();

  // The owner sees who accepted it, and that the customer viewed it.
  await page.reload();
  await expect(page.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(page.getByText("Accepted by")).toBeVisible();
  await expect(
    page.getByText("Viewed by customer").locator("xpath=.."),
  ).not.toHaveText(/Not yet/);

  // The dashboard counts it as won this month, in its chart and the table a screen reader reads.
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
  const won = page.getByText("Won, last 6 months").locator("xpath=..");
  await expect(won).not.toHaveText(/\$0\.00/);
});

// Round seven: an estimate whose email bounces says so on its page, and the address is refused after.
test("an estimate whose email bounces shows Not delivered", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const service = `Drain snake ${stamp}`;
  const customer = `Sam Ortiz ${stamp}`;
  const customerEmail = `sam-${stamp}@example.test`;
  const nav = page.getByRole("navigation", { name: "Main" });

  await page.goto("/");
  await signInByLink(page, request, ownerEmail);

  await nav.getByRole("link", { name: "Price book" }).click();
  const addService = await openDialog(page, "New service", "Add a service");
  await addService
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(service);
  await addService
    .getByRole("textbox", { name: "Price", exact: true })
    .fill("150");
  await addService.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  await nav.getByRole("link", { name: "Customers" }).click();
  const addCustomer = await openDialog(page, "New customer", "Add a customer");
  await addCustomer
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(customer);
  await addCustomer
    .getByRole("textbox", { name: "Email", exact: true })
    .fill(customerEmail);
  await addCustomer
    .getByRole("textbox", { name: "Property address", exact: true })
    .fill("3 Ash Ct");
  await addCustomer
    .getByRole("textbox", { name: "City", exact: true })
    .fill("Dublin");
  await addCustomer
    .getByRole("textbox", { name: "Postal code", exact: true })
    .fill("43017");
  await addCustomer.getByRole("button", { name: "Add customer" }).click();

  await page.getByRole("cell", { name: customer }).click();
  const start = await openDialog(page, "New estimate", "Start an estimate");
  await choose(start, "Property", "3 Ash Ct, Dublin");
  await start.getByRole("button", { name: "Start estimate" }).click();
  await expect(page).toHaveURL(/\/estimates\/[^/]+$/);
  const addLine = await openDialog(
    page,
    "Add service",
    "Add a service from the price book",
  );
  await choose(addLine, "Service", `${service} ($150.00)`);
  await addLine.getByRole("button", { name: "Add line" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  const seen = await inboxSnapshot(request, customerEmail);
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByRole("button", { name: "Send again" })).toBeVisible();
  await nextCustomerLink(request, customerEmail, seen, "estimate");

  await bounce(request, customerEmail);
  await page.reload();
  await expect(page.getByText("Not delivered", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "About Delivery" }).click();
  await expect(
    page.getByText(`Email to ${customerEmail} bounced`),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Send again" }).click();
  await expect(
    page.getByText(`${customer} has an email address that bounced`),
  ).toBeVisible();
});
