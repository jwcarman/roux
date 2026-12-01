import type { LinkProps } from "@tanstack/react-router";
import type { IconType } from "react-icons";

/**
 * Where an item goes: a path the app's router knows. In an app, TanStack Router's registered route
 * tree makes this the union of its paths, so a misspelt or removed route is a type error.
 */
export type NavTo = LinkProps["to"];

/** A page in the navigation. */
export interface NavEntry<Permission extends string> {
  /** The link's text, and its accessible name when only the icon shows. */
  label: string;
  to: NavTo;
  /** The item's icon, a component (`LuUsers` from react-icons): an icon that does not exist does not compile. */
  icon: IconType;
  /** The permission the page needs; the item is hidden from callers without it. One of the app's declared permissions. */
  permission?: Permission;
  /** What the page is for, in one sentence an owner would understand. */
  description: string;
  /**
   * Whether the app opens on this page. Each role may have its own (the owner's Dashboard, a plumber's Today): a caller
   * opens on the first start place they may open, in the navigation's order.
   */
  start?: boolean;
}

/** The app's navigation, made by {@link defineNav}. */
export interface Nav<Permission extends string> {
  /** Every permission the app knows. */
  readonly permissions: readonly Permission[];
  /** The places, in the order they are shown. */
  readonly items: readonly NavEntry<Permission>[];
}

/** The permissions of the person who is signed in, as their session reports them. */
export type Permissions = readonly string[];

/**
 * Declares the app's navigation. `permissions` is every permission the app knows (the strings its
 * roles grant); an item's `permission` must be one of them, which TypeScript checks, and which this
 * checks again when the module loads, so a permission that was renamed on the server fails at once
 * instead of hiding a page from everyone. It also refuses what makes the navigation ambiguous: two
 * items for one place or with one label, a start place after one everyone may open (no one would
 * start on it), and a Home item (`/`) beside a start place that is elsewhere (the app opens on the
 * start place, so Home would be unreachable).
 *
 * @throws Error naming the item and what is wrong
 */
export function defineNav<const Permission extends string>(
  permissions: readonly Permission[],
  items: readonly NavEntry<NoInfer<Permission>>[],
): Nav<Permission> {
  const problems = [...itemProblems(permissions, items), ...startProblems(items)];
  if (problems.length > 0) {
    throw new Error(`The navigation is wrong: ${problems.join("; ")}`);
  }
  return { permissions, items };
}

/** What is wrong with the items one by one: an unknown permission, a second item for a place, a label used twice. */
function itemProblems(permissions: readonly string[], items: readonly NavEntry<string>[]): string[] {
  const problems: string[] = [];
  const seenTo = new Set<string>();
  const seenLabel = new Set<string>();
  for (const item of items) {
    if (item.permission !== undefined && !permissions.includes(item.permission)) {
      problems.push(
        `${item.label} needs the permission "${item.permission}", which is not one of the app's permissions`,
      );
    }
    if (seenTo.has(item.to as string)) {
      problems.push(`${item.label} (${item.to as string}) is a second item for the same place`);
    }
    if (seenLabel.has(item.label)) {
      problems.push(`${item.label} is the label of two items`);
    }
    seenTo.add(item.to as string);
    seenLabel.add(item.label);
  }
  return problems;
}

/** What is wrong with the start places: one no one would reach, and a Home item the app never shows. */
function startProblems(items: readonly NavEntry<string>[]): string[] {
  const problems: string[] = [];
  const starts = items.filter((item) => item.start === true);
  // A caller opens on the first start place they may open, so one everyone may open ends the list.
  const forEveryone = starts.findIndex((item) => item.permission === undefined);
  const neverReached = forEveryone === -1 ? [] : starts.slice(forEveryone + 1);
  if (neverReached.length > 0) {
    const open = starts[forEveryone].label;
    problems.push(
      `${neverReached.map((item) => item.label).join(" and ")} ${neverReached.length > 1 ? "are start places" : "is a start place"} ` +
        `after ${open}, which everyone may open: no one would start on ${neverReached.length > 1 ? "them" : "it"}; ` +
        `give ${open} a permission, or take start off ${neverReached.length > 1 ? "them" : "it"}`,
    );
  }
  const home = items.find((item) => item.to === "/");
  const elsewhere = starts.find((item) => item.to !== "/");
  if (home !== undefined && elsewhere !== undefined) {
    problems.push(
      `${home.label} (/) is in the navigation, but the app opens on ${elsewhere.label} (${elsewhere.to as string}): remove ${home.label}`,
    );
  }
  return problems;
}

/** The items a caller with `permissions` may open: none when signed out (`undefined` or `null`). */
export function navItemsFor<Permission extends string>(
  nav: Nav<Permission>,
  permissions: Permissions | null | undefined,
): NavEntry<Permission>[] {
  if (!permissions) {
    return [];
  }
  return nav.items.filter((item) => item.permission === undefined || permissions.includes(item.permission));
}

/**
 * Where `/` sends a caller with `permissions`: the first start place they may open, when it is not
 * `/`; otherwise `null`, and `/` shows Home. A start place they may not open never redirects, so a
 * guard that sends people to `/` cannot loop.
 */
export function startPathFor<Permission extends string>(
  nav: Nav<Permission>,
  permissions: Permissions | null | undefined,
): NavTo | null {
  const start = navItemsFor(nav, permissions).find((item) => item.start === true);
  return start !== undefined && start.to !== "/" ? start.to : null;
}

/**
 * Where opening `/` sends a caller: the start place, unless the history `state` says a guard sent
 * them to Home (`home: true`, so a start place that refuses them cannot loop); `null` shows Home.
 */
export function openingRedirect<Permission extends string>(
  nav: Nav<Permission>,
  permissions: Permissions | null | undefined,
  state: { home?: unknown },
): NavTo | null {
  return state.home === true ? null : startPathFor(nav, permissions);
}
