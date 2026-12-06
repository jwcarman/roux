import { getConfig } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("the test setup", () => {
  it("waits up to five seconds for what a test looks for", () => {
    expect(getConfig().asyncUtilTimeout).toBe(5000);
  });
});
