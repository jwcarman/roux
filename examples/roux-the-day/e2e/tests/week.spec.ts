import { expect, test } from "@playwright/test";
import { ownerEmail, signInByLink } from "./helpers";

test("an item added for today is on today in Week, its grid, Agenda and Month, and a link to the item", async ({
  page,
  request,
}) => {
  const title = `Water the plants ${Date.now()}`;

  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Items" }).click();
  // Day left blank: the item is for today.
  await page.getByRole("textbox", { name: "New item" }).fill(title);
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Item added" }),
  ).toBeVisible();

  await nav.getByRole("link", { name: "Week" }).click();
  const today = page.locator('[aria-current="date"]');
  await expect(today.getByRole("link", { name: title })).toBeVisible();

  // On the time grid, an item with no time is in the all-day strip; Grid stays through a reload.
  const layouts = page.getByRole("group", { name: "Layout" });
  await layouts.getByRole("button", { name: "Grid" }).click();
  const allDay = page.getByRole("group", { name: "All day" });
  await expect(allDay.getByRole("link", { name: title })).toBeVisible();
  await page.reload();
  await expect(layouts.getByRole("button", { name: "Grid" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(allDay.getByRole("link", { name: title })).toBeVisible();

  const views = page.getByRole("group", { name: "View" });
  await views.getByRole("button", { name: "Agenda" }).click();
  await expect(today.getByRole("link", { name: title })).toBeVisible();

  await views.getByRole("button", { name: "Month" }).click();
  await expect(today.getByRole("link", { name: title })).toBeVisible();
  await today.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
});

test("the week shown and the view stay through a reload", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Week" })
    .click();

  // The range shown, "Nov 29 – Dec 5, 2026": the only heading with a dash.
  const range = page.getByRole("heading", { name: / – / });
  const thisWeek = await range.textContent();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(range).not.toHaveText(thisWeek ?? "");
  const nextWeek = await range.textContent();
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Agenda" })
    .click();

  await page.reload();
  await expect(range).toHaveText(nextWeek ?? "");
  await expect(
    page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: "Agenda" }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Previous" }).click();
  await expect(range).toHaveText(thisWeek ?? "");
});
