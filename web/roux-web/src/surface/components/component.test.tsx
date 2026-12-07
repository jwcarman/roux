// @vitest-environment jsdom
// A catalog component's hooks say how to fix a misuse: one is for a component built with defineComponent, drawn
// inside a surface.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildChildren, chosenText, formatValue, useComponentId, useSurfaceModel } from "./component";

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

  it("readsNothingAsBlankWhateverItsFormat", () => {
    expect(formatValue(null, "money")).toBe("");
    expect(formatValue(undefined, "list")).toBe("");
  });

  it("readsAValueAsPlainTextWhenItsFormatDoesNotFitItsKind", () => {
    expect(formatValue("12.50", "money")).toBe("12.50");
    expect(formatValue(7, "date")).toBe("7");
    expect(formatValue(["Ann", "Bo"])).toBe("");
    expect(formatValue("2026-11-25T15:30:00Z")).toBe("2026-11-25T15:30:00Z");
  });

  it("readsANumberAndAYesOrNoAsTheyAre", () => {
    expect(formatValue(7)).toBe("7");
    expect(formatValue(0)).toBe("0");
    expect(formatValue(true)).toBe("Yes");
  });

  it("showsAPhoneNumberAsPeopleWriteIt", () => {
    expect(formatValue("+16145550142", "phone")).toBe("(614) 555-0142");
  });
});

describe("chosenText", () => {
  it("is the text, or the winning rule's text", () => {
    expect(chosenText("None yet")).toBe("None yet");
    expect(chosenText([{ if: false, then: "a" }, { then: "b" }])).toBe("b");
  });

  it("is undefined for anything that is not text, so the component's default shows", () => {
    expect(chosenText(7)).toBeUndefined();
    expect(chosenText([{ then: 7 }])).toBeUndefined();
    expect(chosenText(undefined)).toBeUndefined();
  });
});
