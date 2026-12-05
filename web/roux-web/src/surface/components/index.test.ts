// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { rouxCatalog } from "../../a2ui";
import { surfaceComponents } from ".";

describe("surfaceComponents", () => {
  it("implements every component in the roux catalog's document", () => {
    const names = Object.keys(rouxCatalog.document.components as Record<string, unknown>);
    expect([...surfaceComponents.components.keys()].sort()).toEqual(names.sort());
  });
});
