// @vitest-environment jsdom
// A catalog component's hooks say how to fix a misuse: one is for a component built with defineComponent, drawn
// inside a surface.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildChildren, formatValue, useComponentId, useSurfaceModel } from "./component";

function Id() {
  return <span>{useComponentId()}</span>;
}

function Model() {
  useSurfaceModel();
  return null;
}

describe("a catalog component's hooks", () => {
  it("refusesAnIdOutsideDefineComponent", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Id />)).toThrow(
      "useComponentId is for a catalog component's render: build it with defineComponent.",
    );
  });

  it("refusesASurfaceModelOutsideASurface", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Model />)).toThrow("A catalog component renders only inside a surface");
  });
});

describe("buildChildren", () => {
  it("keysATemplateChildByItsIdAndScope", () => {
    const built = buildChildren(["a", { id: "row", basePath: "/items/0" }], (id, basePath) => `${id}@${basePath}`);
    expect(built.map((child) => (child as { key: string }).key)).toEqual(["a", "row@/items/0"]);
    const { container } = render(<>{built}</>);
    expect(container.textContent).toBe("a@undefinedrow@/items/0");
  });
});

describe("formatValue", () => {
  it("readsAValueNoFormatFitsAsNothing", () => {
    expect(formatValue({ unexpected: true })).toBe("");
  });
});
