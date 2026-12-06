import { describe, expect, it } from "vitest";
import { givableRoles, navItemsFor, roleName, startFor } from "@jwcarman/roux-web/navigation";
import { ITEMS_READ, PERMISSIONS, THEME_MANAGE, USERS_READ } from "./permissions.gen";
import { APP, SUPERADMIN } from "./app.gen";

describe("the app's roles and sidebar (app.json)", () => {
  it("lists every page to someone who may see them all, saying where each is and what it is for", () => {
    expect(
      navItemsFor(APP, [ITEMS_READ, USERS_READ, THEME_MANAGE]).map(({ label, to, description }) => ({
        label,
        to,
        description,
      })),
    ).toEqual([
      { label: "Home", to: "/", description: "A welcome page." },
      { label: "Items", to: "/items", description: "The team's plans: what is happening, when, and who has it." },
      { label: "Week", to: "/week", description: "The week at a glance: Monday to Sunday, a day at a time." },
      { label: "Users", to: "/users", description: "Who can use the app and what they may do." },
      { label: "Appearance", to: "/appearance", description: "The app's colours, corners and font." },
    ]);
  });

  it("leaves out a page that needs a permission the caller lacks", () => {
    expect(navItemsFor(APP, []).map((item) => item.label)).toEqual(["Home"]);
  });

  it("opens every role on Home", () => {
    expect(startFor(APP, SUPERADMIN, {})).toBeNull();
    expect(startFor(APP, "user", {})).toBeNull();
  });

  it("names the roles, and lets an inviter holding every permission give a team member or a viewer but never the owner", () => {
    expect(roleName(APP, SUPERADMIN)).toBe("Owner");
    expect(roleName(APP, "user")).toBe("Team member");
    expect(roleName(APP, "viewer")).toBe("Viewer");
    expect(givableRoles(APP, PERMISSIONS).map((role) => role.id)).toEqual(["user", "viewer"]);
  });
});
