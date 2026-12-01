import { describe, expect, it } from "vitest";
import { ESTIMATES_READ, INVOICES_READ, JOBS_READ, JOBS_WORK, USERS_READ, THEME_MANAGE } from "./../permissions.gen";
import { navItemsFor, openingRedirect } from "@jwcarman/roux-web/navigation";
import { nav } from "./nav";

describe("the app's navigation", () => {
  it("lists every page to someone who may see them all", () => {
    expect(navItemsFor(nav, [ESTIMATES_READ, USERS_READ, THEME_MANAGE]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Estimates",
      "Users",
      "Appearance",
    ]);
  });

  it("puts a plumber's day and the owner's jobs after the Dashboard", () => {
    expect(navItemsFor(nav, [ESTIMATES_READ, JOBS_READ, JOBS_WORK]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Today",
      "Jobs",
      "Estimates",
    ]);
  });

  it("opens on Today for a plumber, and on the Dashboard for the owner", () => {
    expect(openingRedirect(nav, [JOBS_WORK, USERS_READ], {})).toBe("/today");
    expect(openingRedirect(nav, [ESTIMATES_READ, JOBS_READ, JOBS_WORK], {})).toBe("/dashboard");
  });

  it("puts invoices after the estimates they follow from", () => {
    expect(navItemsFor(nav, [ESTIMATES_READ, INVOICES_READ]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Estimates",
      "Invoices",
    ]);
  });

  it("leaves out a page that needs a permission the caller lacks", () => {
    expect(navItemsFor(nav, [USERS_READ]).map((item) => item.label)).toEqual(["Users"]);
  });

  it("opens on the Dashboard for someone who may see estimates", () => {
    expect(openingRedirect(nav, [ESTIMATES_READ], {})).toBe("/dashboard");
  });

  it("opens on Home for someone who may not", () => {
    expect(openingRedirect(nav, [USERS_READ], {})).toBeNull();
  });

  it("says where each page is and what it is for, opening on the Dashboard", () => {
    expect(
      navItemsFor(nav, [ESTIMATES_READ]).map(({ label, to, description, start }) => ({
        label,
        to,
        description,
        start,
      })),
    ).toEqual([
      { label: "Dashboard", to: "/dashboard", description: "What is open, won and lost, at a glance.", start: true },
      {
        label: "Estimates",
        to: "/estimates",
        description: "Prices offered for a job, until the customer decides.",
        start: undefined,
      },
    ]);
  });
});
