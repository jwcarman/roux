import { describe, expect, it } from "vitest";
import { givableRoles, navItemsFor, roleName, startFor } from "@jwcarman/roux-web/navigation";
import {
  ESTIMATES_READ,
  INVOICES_READ,
  JOBS_READ,
  JOBS_WORK,
  PERMISSIONS,
  USERS_READ,
  THEME_MANAGE,
} from "./permissions.gen";
import { APP, SUPERADMIN } from "./app.gen";

describe("the app's roles and sidebar (app.json)", () => {
  it("lists every page to someone who may see them all", () => {
    expect(navItemsFor(APP, [ESTIMATES_READ, USERS_READ, THEME_MANAGE]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Estimates",
      "Users",
      "Appearance",
    ]);
  });

  it("puts a plumber's day and the owner's jobs after the Dashboard", () => {
    expect(navItemsFor(APP, [ESTIMATES_READ, JOBS_READ, JOBS_WORK]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Today",
      "Jobs",
      "Estimates",
    ]);
  });

  it("puts invoices after the estimates they follow from", () => {
    expect(navItemsFor(APP, [ESTIMATES_READ, INVOICES_READ]).map((item) => item.label)).toEqual([
      "Dashboard",
      "Estimates",
      "Invoices",
    ]);
  });

  it("leaves out a page that needs a permission the caller lacks", () => {
    expect(navItemsFor(APP, [USERS_READ]).map((item) => item.label)).toEqual(["Users"]);
  });

  it("opens the owner on the Dashboard, a plumber on Today and the office on Users", () => {
    expect(startFor(APP, SUPERADMIN, {})).toBe("/dashboard");
    expect(startFor(APP, "plumber", {})).toBe("/today");
    expect(startFor(APP, "user", {})).toBe("/users");
  });

  it("names the roles, and lets an inviter holding every permission give a plumber or the office but never the owner", () => {
    expect(roleName(APP, SUPERADMIN)).toBe("Owner");
    expect(roleName(APP, "plumber")).toBe("Plumber");
    expect(roleName(APP, "user")).toBe("Office");
    expect(givableRoles(APP, PERMISSIONS).map((role) => role.id)).toEqual(["plumber", "user"]);
  });

  it("says where each page is and what it is for", () => {
    expect(
      navItemsFor(APP, [ESTIMATES_READ]).map(({ label, to, description }) => ({ label, to, description })),
    ).toEqual([
      { label: "Dashboard", to: "/dashboard", description: "What is open, won and lost, at a glance." },
      { label: "Estimates", to: "/estimates", description: "Prices offered for a job, until the customer decides." },
    ]);
  });
});
