// Generated from the contract files by roux generate. Do not edit.

export const THEME_MANAGE = "theme.manage";
export const USERS_READ = "users.read";
export const USERS_INVITE = "users.invite";
export const USERS_MANAGE = "users.manage";
export const USERS_OWNERS = "users.owners";
export const ADMIN = "roux.admin";

/** Every permission there is: what the navigation's items may need. */
export const PERMISSIONS = [
  THEME_MANAGE,
  USERS_READ,
  USERS_INVITE,
  USERS_MANAGE,
  USERS_OWNERS,
  ADMIN,
] as const;

export type Permission = (typeof PERMISSIONS)[number];
