// Generated from app.json by roux generate. Do not edit.

import type { AppDefinition } from "@jwcarman/roux-web/navigation";
import { LuHouse, LuPalette, LuUsers } from "react-icons/lu";
import type { Permission } from "./permissions.gen";

/** The id of the role that holds every permission the app declares. */
export const SUPERADMIN = "superadmin";

/** The app's name, its roles (in app.json's order) and its sidebar. */
export const APP: AppDefinition<Permission> = {
  name: "Roux App",
  roles: [
    { id: "superadmin", name: "Owner", permissions: ["theme.manage", "users.invite", "users.manage", "users.read", "users.superadmins"], start: "/" },
    { id: "user", name: "Team member", permissions: ["users.read"], start: "/" },
  ],
  nav: [
    {
      label: "Home",
      to: "/",
      icon: LuHouse,
      description: "A welcome page.",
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
