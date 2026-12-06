import type { LinkProps } from "@tanstack/react-router";
import type { IconType } from "react-icons";

/**
 * Where an item goes: a path the app's router knows. In an app, TanStack Router's registered route
 * tree makes this the union of its paths, so a misspelt or removed route is a type error.
 */
export type NavTo = LinkProps["to"];

/** A page in the sidebar, as app.json declares it (app.gen.ts writes the icon as its component). */
export interface NavEntry<Permission extends string> {
  /** The link's text, and its accessible name when only the icon shows. */
  label: string;
  to: NavTo;
  /** The item's icon, a component (`LuUsers` from react-icons). */
  icon: IconType;
  /** The permission the page needs; the item is hidden from callers without it. */
  permission?: Permission;
  /** What the page is for, in one sentence an owner would understand. */
  description: string;
}

/** A role, as app.json declares it: `permissions` is everything it holds, its includes followed. */
export interface AppRole<Permission extends string> {
  id: string;
  /** What people read: "Office manager". */
  name: string;
  permissions: readonly Permission[];
  /** Where a holder opens after signing in: a sidebar entry the role may see. */
  start: NavTo;
}

/** The app's name, roles and sidebar: `APP` in the app's generated `app.gen.ts`, from app.json. */
export interface AppDefinition<Permission extends string> {
  name: string;
  /** In app.json's order: the order the invite and change-role pickers offer them. */
  roles: readonly AppRole<Permission>[];
  /** The sidebar, in order. */
  nav: readonly NavEntry<Permission>[];
}

/** The permissions of the person who is signed in, as their session reports them. */
export type Permissions = readonly string[];

/** The id of the role holding every permission (`SUPERADMIN` in app.gen.ts); never given by an invitation. */
const SUPERADMIN = "superadmin";

/** The entries a caller with `permissions` may open: none when signed out (`undefined` or `null`). */
export function navItemsFor<Permission extends string>(
  app: AppDefinition<Permission>,
  permissions: Permissions | null | undefined,
): NavEntry<Permission>[] {
  if (!permissions) {
    return [];
  }
  return app.nav.filter((item) => item.permission === undefined || permissions.includes(item.permission));
}

/**
 * Where opening `/` sends a caller holding `role` (the session's `me.role`): the role's start, when it is
 * not `/`; otherwise `null`, and `/` shows Home. The history `state` saying a guard sent them Home
 * (`home: true`) is `null` too, so a start page that refuses them cannot loop.
 */
export function startFor<Permission extends string>(
  app: AppDefinition<Permission>,
  role: string | null,
  state: { home?: unknown },
): NavTo | null {
  if (state.home === true) {
    return null;
  }
  const start = app.roles.find((r) => r.id === role)?.start;
  return start !== undefined && start !== "/" ? start : null;
}

/**
 * The roles a caller holding `permissions` may give (invite someone to, or change someone to): every
 * role but superadmin whose permissions they all hold, in app.json's order. The server checks the same.
 */
export function givableRoles<Permission extends string>(
  app: AppDefinition<Permission>,
  permissions: Permissions,
): AppRole<Permission>[] {
  return app.roles.filter(
    (role) => role.id !== SUPERADMIN && role.permissions.every((permission) => permissions.includes(permission)),
  );
}

/** The role's name, what people read; the id itself for a role the app does not declare. */
export function roleName<Permission extends string>(app: AppDefinition<Permission>, id: string): string {
  return app.roles.find((role) => role.id === id)?.name ?? id;
}
