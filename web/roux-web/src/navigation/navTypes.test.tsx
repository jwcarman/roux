import { describe, expect, it } from "vitest";
import { LuHouse } from "react-icons/lu";
import type { AppDefinition } from "./nav";
import "../testing/router";

/*
 * Type tests: the lines with @ts-expect-error must NOT compile (`npm run typecheck` fails if one
 * does). They run nothing.
 */
describe("the app definition's types", () => {
  it("checks the route, the permission and the icon", () => {
    expect(checks).toBeTypeOf("function");
  });
});

function checks() {
  type Permission = "members.read";
  const entry = { label: "Members", icon: LuHouse, description: "." };
  const role = { id: "superadmin", name: "Owner", permissions: ["members.read" as const] };

  const ok: AppDefinition<Permission> = {
    name: "Dojo",
    roles: [{ ...role, start: "/" }],
    nav: [
      { ...entry, to: "/" },
      { ...entry, label: "M", to: "/members", permission: "members.read" },
    ],
  };
  const badRoute: AppDefinition<Permission> = {
    name: "Dojo",
    roles: [{ ...role, start: "/" }],
    // @ts-expect-error a route the router does not know
    nav: [{ ...entry, to: "/nowhere" }],
  };
  const badPermission: AppDefinition<Permission> = {
    name: "Dojo",
    roles: [{ ...role, start: "/" }],
    // @ts-expect-error a permission the app does not declare
    nav: [{ ...entry, to: "/members", permission: "members.raed" }],
  };
  const badIcon: AppDefinition<Permission> = {
    name: "Dojo",
    roles: [{ ...role, start: "/" }],
    // @ts-expect-error an icon is a component, not a name
    nav: [{ ...entry, to: "/", icon: "house" }],
  };
  const badStart: AppDefinition<Permission> = {
    name: "Dojo",
    // @ts-expect-error a start the router does not know
    roles: [{ ...role, start: "/nowhere" }],
    nav: [],
  };
  return [ok, badRoute, badPermission, badIcon, badStart];
}
