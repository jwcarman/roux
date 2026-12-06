import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { ownerEmail, ownerName, signInByLink } from "./helpers";

/** Signs the owner in and opens Items from the nav, once the surface has its counts and its list. */
async function openItems(page: Page, request: APIRequestContext) {
  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Items" })
    .click();
  await expect(page.getByRole("heading", { name: "Items" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
}

/** A Stat's number: its label is a term, its value the definition after it. */
function stat(page: Page, label: string): Locator {
  return page
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::*[1]");
}

async function statValue(page: Page, label: string): Promise<number> {
  return Number(await stat(page, label).textContent());
}

/** Adds items through the addItem command, as the signed-in page (its session and CSRF cookie). */
async function addItems(page: Page, titles: string[]) {
  await page.evaluate(async (all) => {
    const cookie = document.cookie
      .split("; ")
      .find((c) => c.startsWith("XSRF-TOKEN="));
    const token = decodeURIComponent(cookie?.slice("XSRF-TOKEN=".length) ?? "");
    for (const title of all) {
      const response = await fetch("/api/commands/addItem", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-XSRF-TOKEN": token,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ title }),
      });
      if (!response.ok) {
        throw new Error(`addItem ${title}: ${response.status}`);
      }
    }
  }, titles);
}

/** The table's data rows (the header row has no cells). */
function dataRows(page: Page): Locator {
  return page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("cell") });
}

/** A checkbox's label, which a person clicks: Chakra's input itself is visually hidden. */
function checkboxLabel(page: Page, name: string) {
  return page
    .locator("label")
    .filter({ has: page.getByRole("checkbox", { name }) });
}

test("the owner adds an item for today, sees the counts move, and finds it by search and filter", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const title = `Order the venue ${stamp}`;
  await openItems(page, request);
  const open = await statValue(page, "Open");
  const today = await statValue(page, "Today");

  // Day left blank: the item is for today.
  const draftTitle = page.getByRole("textbox", { name: "New item" });
  await draftTitle.fill(title);
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Item added" }),
  ).toBeVisible();
  await expect(draftTitle).toHaveValue("");
  await expect(stat(page, "Open")).toHaveText(String(open + 1));
  await expect(stat(page, "Today")).toHaveText(String(today + 1));

  await page.getByRole("textbox", { name: "Search" }).fill(String(stamp));
  const row = dataRows(page).filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(row.getByText("Open")).toBeVisible();

  /** A chip of a filter group, such as "When" > "Overdue". */
  const chip = (group: string, name: string) =>
    page.getByRole("group", { name: group }).getByRole("button", { name });
  await expect(chip("When", "Any time")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await chip("When", "Overdue").click();
  await expect(chip("When", "Overdue")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("When", "Any time")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByText("No items match these filters")).toBeVisible();
  await chip("When", "Today").click();
  await expect(row).toHaveCount(1);
  await chip("Status", "Done").click();
  await expect(chip("Status", "Done")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No items match these filters")).toBeVisible();
  await chip("Status", "Open").click();
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("cell", { name: "All day" })).toBeVisible();
  await chip("Assigned to", "Mine").click();
  await expect(chip("Assigned to", "Mine")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await chip("Assigned to", "Anyone").click();
  await expect(row).toHaveCount(1);

  await row.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(title);

  // Assigned to: a chip per person on the item, each with its remove button; the rest are picked by search.
  const remove = page.getByRole("button", { name: `Remove ${ownerName}` });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.getByRole("combobox", { name: "Assigned to" }).fill(ownerName);
  await page.getByRole("option", { name: ownerName, exact: true }).click();
  await expect(remove).toBeVisible();
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Item saved" }),
  ).toBeVisible();
});

test("the list pages and sorts by title", async ({ page, request }) => {
  const stamp = Date.now();
  // One more than a page (20): page 2 holds the last.
  const titles = Array.from(
    { length: 21 },
    (_, i) => `Page ${stamp} ${String(i + 1).padStart(2, "0")}`,
  );
  await openItems(page, request);
  await addItems(page, titles);
  await page.getByRole("textbox", { name: "Search" }).fill(`Page ${stamp}`);
  await expect(dataRows(page)).toHaveCount(20);

  await page.getByRole("button", { name: "Title" }).click();
  await expect(dataRows(page).first()).toContainText(titles[0]);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText(titles[20]);

  // Sorting again goes back to the first page, now Z to A.
  await page.getByRole("button", { name: "Title" }).click();
  await expect(dataRows(page)).toHaveCount(20);
  await expect(dataRows(page).first()).toContainText(titles[20]);
});

test("the add form takes its rules from the contract: a blank title is caught, and the title stops at 120", async ({
  page,
  request,
}) => {
  await openItems(page, request);
  const draftTitle = page.getByRole("textbox", { name: "New item" });

  const adds: string[] = [];
  page.on("request", (sent) => {
    if (sent.url().includes("/api/commands/addItem")) adds.push(sent.url());
  });

  // The contract's rule, on leaving the field: no request yet.
  await draftTitle.focus();
  await draftTitle.blur();
  await expect(page.getByText("Must not be blank")).toBeVisible();
  expect(adds).toEqual([]);

  // The contract's limit: the field takes no more than 120 characters.
  await draftTitle.fill("x".repeat(121));
  await expect(draftTitle).toHaveValue("x".repeat(120));
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByText("Item added")).toBeVisible();
  expect(adds).toHaveLength(1);
});

test("an item added already done keeps its estimate, and its page shows both", async ({
  page,
  request,
}) => {
  const title = `Fixed the sink ${Date.now()}`;
  await openItems(page, request);
  await page.getByRole("textbox", { name: "New item" }).fill(title);
  const estimate = page.getByRole("spinbutton", { name: /^Estimate/ });
  await estimate.fill("30");
  // Chakra's checkbox input is visually hidden: a person clicks its label.
  await checkboxLabel(page, "Done").click();
  await expect(page.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Item added" }),
  ).toBeVisible();
  await expect(estimate).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Done" })).not.toBeChecked();

  await page.getByRole("textbox", { name: "Search" }).fill(title);
  await dataRows(page)
    .filter({ hasText: title })
    .getByRole("link", { name: title })
    .click();
  await expect(page.getByRole("spinbutton", { name: /^Estimate/ })).toHaveValue(
    "30",
  );
  await expect(page.getByRole("checkbox", { name: "Done" })).toBeChecked();
});

test("an item added with a cost and when it was finished shows both on its page, as the organization's time", async ({
  page,
  request,
}) => {
  const title = `Order the venue ${Date.now()}`;
  await openItems(page, request);
  await page.getByRole("textbox", { name: "New item" }).fill(title);
  await page.getByRole("textbox", { name: "Cost", exact: true }).fill("450.50");
  await page
    .getByRole("textbox", { name: "Finished at", exact: true })
    .fill("2026-11-25T09:30");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Item added" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Cost", exact: true }),
  ).toHaveValue("");

  await page.getByRole("textbox", { name: "Search" }).fill(title);
  await dataRows(page)
    .filter({ hasText: title })
    .getByRole("link", { name: title })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Cost", exact: true }),
  ).toHaveValue("450.50");
  await expect(
    page.getByRole("textbox", { name: "Finished at", exact: true }),
  ).toHaveValue("2026-11-25T09:30");
});
