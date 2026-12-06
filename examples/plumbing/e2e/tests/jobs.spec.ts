import { expect, test } from "@playwright/test";
import {
  choose,
  inboxSnapshot,
  invite,
  nextText,
  openDialog,
  openLink,
  ownerEmail,
  signInByLink,
} from "./helpers";

// Rounds three and four end to end: an accepted estimate becomes a job to schedule; the owner schedules it today
// with a plumber, the plumber, on a phone, checks in and out, and the owner bills the done job and records its payment. Names carry the time so a rerun is new.
test("the owner schedules a sold job, the plumber checks in and out from a phone, and the owner is paid", async ({
  browser,
  page,
  request,
}) => {
  const stamp = Date.now();
  const service = `Sump pump swap ${stamp}`;
  const customer = `Sam Ortiz ${stamp}`;
  const plumber = `Rosa ${stamp.toString(36)}`;
  const plumberEmail = `rosa.${stamp.toString(36)}@example.test`;
  // The customer's phone, new each run, so the texts to it are this run's.
  const last4 = String(stamp).slice(-4);
  const customerPhone = `+1614555${last4}`;
  const nav = page.getByRole("navigation", { name: "Main" });

  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  const plumberLink = await invite(
    page,
    request,
    plumber,
    plumberEmail,
    "Plumber",
  );

  // A service, a customer and an estimate the customer accepts.
  await nav.getByRole("link", { name: "Price book" }).click();
  const addService = await openDialog(page, "New service", "Add a service");
  await addService
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(service);
  await addService
    .getByRole("textbox", { name: "Price", exact: true })
    .fill("350");
  await addService.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  await nav.getByRole("link", { name: "Customers" }).click();
  const addCustomer = await openDialog(page, "New customer", "Add a customer");
  await addCustomer
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(customer);
  // Sending needs an address: the estimate and the invoice go to the customer by email.
  await addCustomer
    .getByRole("textbox", { name: "Email", exact: true })
    .fill(`customer-${Date.now()}@example.test`);
  // And the customer takes texts: the plumber texts them when on the way.
  await addCustomer
    .getByRole("textbox", { name: "Phone", exact: true })
    .fill(`614-555-${last4}`);
  await addCustomer.getByText("Send texts").click();
  await expect(
    addCustomer.getByRole("checkbox", { name: "Send texts" }),
  ).toBeChecked();
  await addCustomer
    .getByRole("textbox", { name: "Property address", exact: true })
    .fill("12 Elm St");
  await addCustomer
    .getByRole("textbox", { name: "City", exact: true })
    .fill("Dublin");
  await addCustomer
    .getByRole("textbox", { name: "Postal code", exact: true })
    .fill("43017");
  await addCustomer.getByRole("button", { name: "Add customer" }).click();
  await page.getByRole("cell", { name: customer }).click();
  const start = await openDialog(page, "New estimate", "Start an estimate");
  await choose(start, "Property", "12 Elm St, Dublin");
  await start.getByRole("button", { name: "Start estimate" }).click();
  const addLine = await openDialog(
    page,
    "Add service",
    "Add a service from the price book",
  );
  await choose(addLine, "Service", `${service} ($350.00)`);
  await addLine.getByRole("button", { name: "Add line" }).click();
  await page.getByRole("button", { name: "Send to customer" }).click();
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Estimate accepted")).toBeVisible();

  // The job waits to be scheduled; the owner schedules it today, with the plumber.
  await nav.getByRole("link", { name: "Jobs" }).click();
  const waiting = page.getByRole("row").filter({ hasText: customer });
  await waiting.getByRole("cell", { name: customer }).click();
  await expect(page).toHaveURL(/\/jobs\/[^/]+$/);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
  }).format(new Date());
  const schedule = await openDialog(page, "Schedule", "Schedule the job");
  await schedule.getByRole("textbox", { name: "Day", exact: true }).fill(today);
  await schedule
    .getByRole("textbox", { name: "Time", exact: true })
    .fill("00:30");
  await choose(schedule, "Length", "2 hours");
  await choose(schedule, "Plumber", plumber);
  await schedule.getByRole("button", { name: "Schedule" }).click();
  await expect(schedule).toBeHidden();
  await expect(page.getByText(plumber).first()).toBeVisible();

  // The plumber, on a phone, opens on Today, taps the job, and checks in and out.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const plumberPage = await phone.newPage();
  await openLink(plumberPage, plumberLink);
  await expect(
    plumberPage.getByRole("heading", { name: "Today" }),
  ).toBeVisible();
  await plumberPage.getByRole("link", { name: new RegExp(customer) }).click();
  await expect(
    plumberPage.getByRole("heading", { name: customer }),
  ).toBeVisible();
  // On the way: one tap texts the customer when to expect them.
  const texted = await inboxSnapshot(request, customerPhone);
  await plumberPage.getByRole("button", { name: "On my way" }).click();
  await plumberPage
    .getByRole("dialog", { name: "Tell the customer you're on the way" })
    .getByRole("button", { name: "Send text" })
    .click();
  await expect(plumberPage.getByText("Customer texted")).toBeVisible();
  await nextText(
    request,
    customerPhone,
    texted,
    new RegExp(
      `${plumber} from Northside Plumbing is on the way, arriving about \\d{1,2}:\\d{2} [AP]M`,
    ),
  );
  await plumberPage.getByRole("button", { name: "I'm here" }).click();
  await expect(
    plumberPage.getByRole("button", { name: "I'm here" }),
  ).toHaveCount(0);
  await plumberPage.getByRole("button", { name: "I'm done" }).click();
  await expect(
    plumberPage.getByRole("button", { name: "I'm done" }),
  ).toHaveCount(0);
  await expect(plumberPage.getByText("Not yet")).toHaveCount(0);
  await phone.close();

  // The owner's job page shows both times, which the owner may now correct.
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Correct times" }),
  ).toBeVisible();
  await expect(page.getByText("Not yet")).toHaveCount(0);

  // The done job is ready to bill: its invoice copies the estimate, is sent as the next number, and is paid in full.
  await nav.getByRole("link", { name: "Invoices" }).click();
  const ready = page.getByRole("row").filter({ hasText: customer });
  await ready.getByRole("button", { name: "Make invoice" }).click();
  await expect(
    page.getByRole("heading", { name: /^Draft invoice for job \d+$/ }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(
    page.getByRole("heading", { name: /^Invoice INV-\d{4}$/ }),
  ).toBeVisible();
  const balance = page
    .getByText("Balance", { exact: true })
    .locator("xpath=following-sibling::*[1]");
  const owed = (await balance.innerText()).replace(/[$,]/g, "");
  const pay = await openDialog(page, "Record payment", "Record a payment");
  await pay.getByRole("textbox", { name: "Amount", exact: true }).fill(owed);
  await pay.getByRole("textbox", { name: "Paid on", exact: true }).fill(today);
  await pay.getByRole("button", { name: "Record payment" }).click();
  await expect(pay).toBeHidden();
  await expect(balance).toHaveText("$0.00");
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record payment" }),
  ).toHaveCount(0);
});
