import { describe, expect, it } from "vitest";
import { SurfaceRefusal } from "./surfaceProblem";

describe("a surface refused", () => {
  it("is named, and says each problem on its own line under the surface's", () => {
    const refusal = new SurfaceRefusal("items", [
      { code: "a", message: "first." },
      { code: "b", message: "second." },
    ]);
    expect(refusal.name).toBe("SurfaceRefusal");
    expect(refusal.message).toBe("items is not a surface roux can type:\nfirst.\nsecond.");
    expect(refusal.problems.map((problem) => problem.code)).toEqual(["a", "b"]);
  });
});
