import { roleName } from "@jwcarman/roux-web/navigation";
import { APP } from "../app.gen";

/** How a role reads, for a user's page and the directory: its name in app.json; nothing when there is none. */
export function roleLabel(role: string | null): string {
  return role === null ? "" : roleName(APP, role);
}
