// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rulesFor } from "../testing/css";
import { renderWithProviders } from "../testing/render";
import { PublicFrame } from "./PublicFrame";

function frame() {
  renderWithProviders(
    <PublicFrame appName="Northside Plumbing" logo={<svg aria-label="Northside's logo" />}>
      <p>Estimate 1042</p>
      <button type="button">Accept</button>
    </PublicFrame>,
  );
  return { page: screen.getByRole("main"), header: screen.getByRole("banner") };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PublicFrame", () => {
  it("puts the business's logo and name across the top, and the page in the main landmark", () => {
    const { page, header } = frame();

    expect(header).toHaveTextContent("Northside Plumbing");
    expect(header).toContainElement(screen.getByLabelText("Northside's logo"));
    expect(page).toContainElement(screen.getByText("Estimate 1042"));
    expect(page).not.toContainElement(header);
  });

  it("prints the page when Print is pressed", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    frame();

    await userEvent.click(screen.getByRole("button", { name: "Print" }));

    expect(print).toHaveBeenCalledOnce();
  });

  /** An element's rules on a phone (before any media query), and from a small screen up. */
  const phone = (element: Element) => rulesFor(element).split("@media")[0];
  const small = (element: Element) =>
    rulesFor(element)
      .split("@media")
      .filter((rule) => rule.includes("min-width: 30rem"))
      .join("\n");

  it("on a phone, fills the screen with the page: no tint, no margin, no card", () => {
    const { page } = frame();
    const sheet = screen.getByText("Estimate 1042").parentElement!;
    const screenBackdrop = page.parentElement!;

    expect(phone(sheet)).toMatch(/max-width:\s*var\(--chakra-sizes-4xl\)/);
    expect(phone(screenBackdrop)).toMatch(/background:\s*var\(--chakra-colors-bg\)/);
    expect(phone(page)).toMatch(/padding-inline:\s*0;/);
    expect(phone(page)).toMatch(/padding-bottom:\s*0;/);
    expect(phone(sheet)).toMatch(/border-width:\s*0/);
    expect(phone(sheet)).toMatch(/border-radius:\s*var\(--chakra-radii-none\)/);
    expect(phone(sheet)).toMatch(/box-shadow:\s*none;/);
    expect(phone(sheet)).toMatch(/padding:\s*var\(--chakra-spacing-4\)/);
  });

  it("from a small screen up, shows the page as a sheet on a tinted page", () => {
    const { page } = frame();
    const sheet = screen.getByText("Estimate 1042").parentElement!;
    const screenBackdrop = page.parentElement!;

    expect(small(screenBackdrop)).toMatch(/background:\s*var\(--chakra-colors-bg-subtle\)/);
    expect(small(page)).toMatch(/padding-inline:\s*var\(--chakra-spacing-4\)/);
    expect(small(page)).toMatch(/padding-bottom:\s*var\(--chakra-spacing-8\)/);
    expect(small(sheet)).toMatch(/border-width:\s*1px/);
    expect(small(sheet)).toMatch(/border-radius:\s*var\(--chakra-radii-l3\)/);
    expect(small(sheet)).toMatch(/box-shadow:\s*var\(--chakra-shadows-sm\)/);
    expect(small(sheet)).toMatch(/padding:\s*var\(--chakra-spacing-8\)/);
  });

  it("prints only the page: no header, no buttons, no frame around it", () => {
    const { page, header } = frame();
    const sheet = screen.getByText("Estimate 1042").parentElement!;
    const printed = (element: Element) =>
      rulesFor(element)
        .split("@media")
        .filter((rule) => rule.startsWith(" print"))
        .join("\n");

    expect(printed(header)).toMatch(/display:\s*none/);
    expect(printed(sheet)).toMatch(/& button|button\s*\{|button[^{]*\{\s*display:\s*none/);
    expect(printed(sheet)).toMatch(/^ print\{\.[\w-]+\{border-width:0;box-shadow:none;padding:0;\}/);
    expect(printed(page)).toMatch(/padding:\s*0/);
    expect(printed(page.parentElement!)).toMatch(/background:\s*var\(--chakra-colors-white\)/);
  });
});
