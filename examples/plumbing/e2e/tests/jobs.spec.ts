import { expect, test } from "@playwright/test";
import {
  invite,
  openDialog,
  openLink,
  ownerEmail,
  signInByLink,
} from "./helpers";

// Round three end to end: an accepted estimate becomes a job to schedule; the owner schedules it today
// with a plumber, and the plumber, on a phone, checks in and out. Names carry the time so a rerun is new.
test("the owner schedules a sold job and the plumber checks in and out from a phone", async ({
  browser,
  page,
  request,
}) => {
  const stamp = Date.now();
  const service = `Sump pump swap ${stamp}`;
  const customer = `Sam Ortiz ${stamp}`;
  const plumber = `Rosa ${stamp.toString(36)}`;
  const plumberEmail = `rosa.${stamp.toString(36)}@example.test`;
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
  await addService.getByLabel("Name").fill(service);
  await addService.getByLabel("Price").fill("350");
  await addService.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("cell", { name: service })).toBeVisible();

  await nav.getByRole("link", { name: "Customers" }).click();
  const addCustomer = await openDialog(page, "New customer", "Add a customer");
  await addCustomer.getByLabel("Name").fill(customer);
  await addCustomer.getByLabel("Property address").fill("12 Elm St");
  await addCustomer.getByLabel("City").fill("Dublin");
  await addCustomer.getByLabel("Postal code").fill("43017");
  await addCustomer.getByRole("button", { name: "Add customer" }).click();
  await page.getByRole("cell", { name: customer }).click();
  const start = await openDialog(page, "New estimate", "Start an estimate");
  await start
    .getByLabel("Property")
    .selectOption({ label: "12 Elm St, Dublin" });
  await start.getByRole("button", { name: "Start estimate" }).click();
  const addLine = await openDialog(
    page,
    "Add service",
    "Add a service from the price book",
  );
  await addLine
    .getByLabel("Service")
    .selectOption({ label: `${service} ($350.00)` });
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
  await schedule.getByLabel("Day").fill(today);
  await schedule.getByLabel("Time").fill("00:30");
  await schedule.getByLabel("Length").selectOption({ label: "2 hours" });
  await schedule.getByLabel("Plumber").selectOption({ label: plumber });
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
});
