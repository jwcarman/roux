// Generated from app.json by roux generate. Do not edit.

import type { AppDefinition } from "@jwcarman/roux-web/navigation";
import { LuBookOpen, LuContact, LuFileText, LuLayoutDashboard, LuPalette, LuReceipt, LuSun, LuUsers, LuWrench } from "react-icons/lu";
import type { Permission } from "./permissions.gen";

/** The id of the role that holds every permission the app declares. */
export const SUPERADMIN = "superadmin";

/** The app's name, its roles (in app.json's order) and its sidebar. */
export const APP: AppDefinition<Permission> = {
  name: "Northside Plumbing",
  roles: [
    { id: "superadmin", name: "Owner", permissions: ["customers.read", "customers.write", "estimates.read", "estimates.write", "invoices.read", "invoices.write", "jobs.manage", "jobs.read", "jobs.work", "pricebook.manage", "pricebook.read", "theme.manage", "users.invite", "users.manage", "users.read", "users.superadmins"], start: "/dashboard" },
    { id: "plumber", name: "Plumber", permissions: ["jobs.work", "users.read"], start: "/today" },
    { id: "user", name: "Office", permissions: ["users.read"], start: "/users" },
  ],
  nav: [
    {
      label: "Dashboard",
      to: "/dashboard",
      icon: LuLayoutDashboard,
      permission: "estimates.read",
      description: "What is open, won and lost, at a glance.",
    },
    {
      label: "Today",
      to: "/today",
      icon: LuSun,
      permission: "jobs.work",
      description: "Your jobs today: where, what, and checking in and out.",
    },
    {
      label: "Jobs",
      to: "/jobs",
      icon: LuWrench,
      permission: "jobs.read",
      description: "The work sold, waiting for a day and a plumber, then booked.",
    },
    {
      label: "Customers",
      to: "/customers",
      icon: LuContact,
      permission: "customers.read",
      description: "Who the work is for, and where.",
    },
    {
      label: "Estimates",
      to: "/estimates",
      icon: LuFileText,
      permission: "estimates.read",
      description: "Prices offered for a job, until the customer decides.",
    },
    {
      label: "Invoices",
      to: "/invoices",
      icon: LuReceipt,
      permission: "invoices.read",
      description: "What done work is billed, what is paid, and what is owed.",
    },
    {
      label: "Price book",
      to: "/price-book",
      icon: LuBookOpen,
      permission: "pricebook.read",
      description: "The services offered, at a fixed price.",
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
