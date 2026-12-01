import {
  LuBookOpen,
  LuContact,
  LuFileText,
  LuLayoutDashboard,
  LuPalette,
  LuReceipt,
  LuSun,
  LuUsers,
  LuWrench,
} from "react-icons/lu";
import { defineNav } from "@jwcarman/roux-web/navigation";
import { PERMISSIONS } from "../permissions.gen";

/**
 * The sidebar, in order. A new feature's page is one more entry: `to` must be a route that exists,
 * `permission` one of the server's (api.ts), and `icon` a Lucide component, or this does not compile.
 * The person's own pages (Settings) are in the account menu (Layout.tsx), not here.
 */
export const nav = defineNav(PERMISSIONS, [
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: LuLayoutDashboard,
    permission: "estimates.read",
    description: "What is open, won and lost, at a glance.",
    start: true,
  },
  {
    label: "Today",
    to: "/today",
    icon: LuSun,
    permission: "jobs.work",
    description: "Your jobs today: where, what, and checking in and out.",
    start: true,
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
]);
