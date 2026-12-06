import { describe, expect, it } from "vitest";
import { roleLabel } from "./users";

describe("roleLabel", () => {
  it("reads a role by its name in app.json, an undeclared one by its id, and none as nothing", () => {
    expect(roleLabel("superadmin")).toBe("Owner");
    expect(roleLabel("user")).toBe("Office");
    expect(roleLabel("plumber")).toBe("Plumber");
    expect(roleLabel("coach")).toBe("coach");
    expect(roleLabel(null)).toBe("");
  });
});
