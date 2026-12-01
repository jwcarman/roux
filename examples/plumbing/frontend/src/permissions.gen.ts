// Generated from the contract files by roux generate. Do not edit.

export const THEME_MANAGE = "theme.manage";
export const USERS_READ = "users.read";
export const USERS_INVITE = "users.invite";
export const USERS_MANAGE = "users.manage";
export const USERS_OWNERS = "users.owners";
export const ADMIN = "roux.admin";
export const CUSTOMERS_READ = "customers.read";
export const CUSTOMERS_WRITE = "customers.write";
export const ESTIMATES_READ = "estimates.read";
export const ESTIMATES_WRITE = "estimates.write";
export const INVOICES_READ = "invoices.read";
export const INVOICES_WRITE = "invoices.write";
export const JOBS_READ = "jobs.read";
export const JOBS_MANAGE = "jobs.manage";
export const JOBS_WORK = "jobs.work";
export const PRICEBOOK_READ = "pricebook.read";
export const PRICEBOOK_MANAGE = "pricebook.manage";

/** Every permission there is: what the navigation's items may need. */
export const PERMISSIONS = [
  THEME_MANAGE,
  USERS_READ,
  USERS_INVITE,
  USERS_MANAGE,
  USERS_OWNERS,
  ADMIN,
  CUSTOMERS_READ,
  CUSTOMERS_WRITE,
  ESTIMATES_READ,
  ESTIMATES_WRITE,
  INVOICES_READ,
  INVOICES_WRITE,
  JOBS_READ,
  JOBS_MANAGE,
  JOBS_WORK,
  PRICEBOOK_READ,
  PRICEBOOK_MANAGE,
] as const;

export type Permission = (typeof PERMISSIONS)[number];
