// surfaceSchema reports a surface it can't type as a SurfaceSchemaError, which surfaceTypes words for the app; any
// other failure is a fault in the catalog or the library, and surfaces as it is.
import { describe, expect, it, vi } from "vitest";
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { surfaceTypes } from "./surfaceTypes";

vi.mock("@jwcarman/a2ui-surface-schema", async (original) => ({
  ...(await original<typeof import("@jwcarman/a2ui-surface-schema")>()),
  surfaceSchema: () => {
    throw new TypeError("the library broke");
  },
}));

describe("surfaceTypes", () => {
  it("passesOnAFailureThatIsNotTheSurfaces", () => {
    const surface = { id: "x", components: [{ id: "root", component: "Column", children: [] }] };
    const catalog = { components: { Column: { type: "object", properties: {} } } };
    expect(() => surfaceTypes(surface, catalog as unknown as CatalogDocument)).toThrow(TypeError);
  });
});
