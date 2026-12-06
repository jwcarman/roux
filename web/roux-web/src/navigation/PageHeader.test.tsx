// @vitest-environment jsdom
import { Button } from "@chakra-ui/react";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { rulesFor } from "../testing/css";
import { renderInRouter } from "../testing/router";
import { renderWithProviders } from "../testing/render";
import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("titles the page, with its actions beside the title", () => {
    renderWithProviders(
      <PageHeader title="Users">
        <Button>Invite user</Button>
      </PageHeader>,
    );

    const title = screen.getByRole("heading", { level: 2, name: "Users" });
    const invite = screen.getByRole("button", { name: "Invite user" });
    expect(title.parentElement).toBe(invite.parentElement);
  });

  it("stands as tall as a button with or without one, so every page's title sits in one place", () => {
    renderWithProviders(<PageHeader title="Settings" />);

    const header = screen.getByRole("heading", { level: 2, name: "Settings" }).parentElement!;
    expect(rulesFor(header)).toMatch(/min-height:\s*var\(--chakra-sizes-10\)/);
    expect(rulesFor(header)).toMatch(/align-items:\s*center/);
    expect(rulesFor(header)).toMatch(/justify-content:\s*space-between/);
  });

  it("titles the page at the size a surface's title takes, so every page's title looks the same", () => {
    renderWithProviders(<PageHeader title="Users" />);

    expect(rulesFor(screen.getByRole("heading", { level: 2, name: "Users" }))).toContain(
      "font-size:var(--chakra-font-sizes-3xl)",
    );
  });

  it("leads with a back arrow to the page it names, in the title's row, so the title stays where every page has it", async () => {
    renderInRouter(<PageHeader title="Ann Lee" back={{ to: "/members", label: "All members" }} />);

    const back = await screen.findByRole("link", { name: "All members" });
    const title = screen.getByRole("heading", { level: 2, name: "Ann Lee" });
    expect(back).toHaveAttribute("href", "/members");
    expect(back.parentElement).toBe(title.parentElement);
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("has no back arrow without back", () => {
    renderWithProviders(<PageHeader title="Users" />);

    expect(screen.queryByRole("link")).toBeNull();
  });
});
