import { describe, expect, it } from "vitest";
import { LuHouse, LuUsers } from "react-icons/lu";
import { givableRoles, navItemsFor, roleName, startFor, type AppDefinition, type NavEntry } from "./nav";

type Permission = "members.read" | "ranks.read" | "jobs.work";

const home: NavEntry<Permission> = { label: "Home", to: "/", icon: LuHouse, description: "A welcome page." };
const members: NavEntry<Permission> = {
  label: "Members",
  to: "/members",
  icon: LuUsers,
  permission: "members.read",
  description: "Who can use the app.",
};
const ranks: NavEntry<Permission> = {
  label: "Ranks",
  to: "/ranks",
  icon: LuUsers,
  permission: "ranks.read",
  description: "The belts.",
};

const APP: AppDefinition<Permission> = {
  name: "Dojo",
  roles: [
    { id: "superadmin", name: "Owner", permissions: ["jobs.work", "members.read", "ranks.read"], start: "/ranks" },
    { id: "manager", name: "Office manager", permissions: ["members.read", "ranks.read"], start: "/members" },
    { id: "plumber", name: "Plumber", permissions: ["jobs.work", "members.read"], start: "/members" },
    { id: "user", name: "Team member", permissions: ["members.read"], start: "/" },
  ],
  nav: [home, members, ranks],
};

describe("navItemsFor", () => {
  it("is the entries a caller may open, in order", () => {
    expect(navItemsFor(APP, ["members.read"])).toEqual([home, members]);
    expect(navItemsFor(APP, ["members.read", "ranks.read"])).toEqual([home, members, ranks]);
  });

  it("is nothing when signed out", () => {
    expect(navItemsFor(APP, null)).toEqual([]);
    expect(navItemsFor(APP, undefined)).toEqual([]);
  });
});

describe("startFor", () => {
  it("is the role's start when it is another page", () => {
    expect(startFor(APP, "manager", {})).toBe("/members");
    expect(startFor(APP, "superadmin", {})).toBe("/ranks");
  });

  it("is null when the role starts on Home, so Home shows", () => {
    expect(startFor(APP, "user", {})).toBeNull();
  });

  it("is null when a guard sent the caller Home, so a start page that refuses them cannot loop", () => {
    expect(startFor(APP, "manager", { home: true })).toBeNull();
  });

  it("is null for no role or one the app does not declare", () => {
    expect(startFor(APP, null, {})).toBeNull();
    expect(startFor(APP, "gone", {})).toBeNull();
  });
});

describe("givableRoles", () => {
  it("is the roles whose permissions the caller all holds, in the app's order, never superadmin", () => {
    expect(givableRoles(APP, ["members.read", "ranks.read"]).map((r) => r.id)).toEqual(["manager", "user"]);
    expect(givableRoles(APP, ["jobs.work", "members.read", "ranks.read"]).map((r) => r.id)).toEqual([
      "manager",
      "plumber",
      "user",
    ]);
    expect(givableRoles(APP, [])).toEqual([]);
  });
});

describe("roleName", () => {
  it("is the name people read, or the id for a role the app does not declare", () => {
    expect(roleName(APP, "manager")).toBe("Office manager");
    expect(roleName(APP, "gone")).toBe("gone");
  });
});
