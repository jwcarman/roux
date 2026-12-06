// Generated from app.json by roux generate. Do not edit.

import type { AppDefinition } from "@jwcarman/roux-web/navigation";
import { LuCalendarDays, LuHouse, LuListTodo, LuPalette, LuUsers } from "react-icons/lu";
import type { Permission } from "./permissions.gen";

/** The id of the role that holds every permission the app declares. */
export const SUPERADMIN = "superadmin";

/** The app's name, its roles (in app.json's order) and its sidebar. */
export const APP: AppDefinition<Permission> = {
  name: "Roux The Day",
  roles: [
    { id: "superadmin", name: "Owner", permissions: ["items.delete.any", "items.read", "items.write", "theme.manage", "users.invite", "users.manage", "users.read", "users.superadmins"], start: "/" },
    { id: "user", name: "Team member", permissions: ["items.read", "items.write", "users.read"], start: "/" },
    { id: "viewer", name: "Viewer", permissions: ["items.read", "users.read"], start: "/" },
  ],
  nav: [
    {
      label: "Home",
      to: "/",
      icon: LuHouse,
      description: "A welcome page.",
    },
    {
      label: "Items",
      to: "/items",
      icon: LuListTodo,
      permission: "items.read",
      description: "The team's plans: what is happening, when, and who has it.",
    },
    {
      label: "Week",
      to: "/week",
      icon: LuCalendarDays,
      permission: "items.read",
      description: "The week at a glance: Monday to Sunday, a day at a time.",
    },
    {
      label: "Users",
      to: "/users",
      icon: LuUsers,
      permission: "users.read",
      description: "Who can use the app and what they may do.",
    },
    {
      label: "Appearance",
      to: "/appearance",
      icon: LuPalette,
      permission: "theme.manage",
      description: "The app's colours, corners and font.",
    },
  ],
};
