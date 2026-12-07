// surfaceSchema reports a surface it can't type as a SurfaceSchemaError, which surfaceTypes words for the app; any
// other failure is a fault in the catalog or the library, and surfaces as it is.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";

const LIBRARY = "@jwcarman/a2ui-surface-schema";

// The broken library is this test's alone: a runner that shares modules between files (Stryker's) must not hand it to
// another file, nor hand this one a surfaceTypes loaded without it.
afterEach(() => {
  vi.doUnmock(LIBRARY);
  vi.resetModules();
});

describe("surfaceTypes", () => {
  it("passesOnAFailureThatIsNotTheSurfaces", async () => {
    vi.resetModules();
    vi.doMock(LIBRARY, async (original) => ({
      ...(await original<typeof import("@jwcarman/a2ui-surface-schema")>()),
      surfaceSchema: () => {
        throw new TypeError("the library broke");
      },
    }));
    const { surfaceTypes } = await import("./surfaceTypes");
    const surface = { id: "x", data: {}, components: [{ id: "root", component: "Column", children: [] }] };
    const catalog = { components: { Column: { type: "object", properties: {} } } };
    expect(() =>
      surfaceTypes(surface, catalog as unknown as CatalogDocument, { version: 1, queries: {}, commands: {} }),
    ).toThrow("the library broke");
  });
});
