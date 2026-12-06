// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderInRouter } from "../../testing/router";
import { startSurface } from "../testSurface";

const header = (props: Record<string, unknown>) => [
  { id: "root", component: "Column", children: ["header"] },
  { id: "header", component: "PageHeader", ...props },
  { id: "remove", component: "Button", label: "Delete", action: { event: { name: "remove" } } },
];

describe("PageHeader", () => {
  it("titles the page with its record's name, as the page's h2", async () => {
    const { element } = startSurface(header({ title: { "@path": "/member/name" } }), { member: { name: "Ann Lee" } });
    renderInRouter(element);
    expect(await screen.findByRole("heading", { level: 2, name: "Ann Lee" })).toBeInTheDocument();
  });

  it("links back to its list with an arrow before the title, and puts its actions beside it", async () => {
    const { element } = startSurface(
      header({ title: "Ann Lee", back: { to: "/members", label: "All members" }, actions: ["remove"] }),
    );
    renderInRouter(element);
    const back = await screen.findByRole("link", { name: "All members" });
    expect(back).toHaveAttribute("href", "/members");
    const title = screen.getByRole("heading", { name: "Ann Lee" });
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.parentElement).toContainElement(screen.getByRole("button", { name: "Delete" }));
  });

  it("has an empty title until its record comes", async () => {
    const { element } = startSurface(header({ title: { "@path": "/member/name" } }));
    renderInRouter(element);
    // The test router's own page draws "Home page" below the surface.
    const [title] = await screen.findAllByRole("heading", { level: 2 });
    expect(title).toHaveTextContent(/^$/);
  });

  it("has no link without back", async () => {
    const { element } = startSurface(header({ title: "Members" }));
    renderInRouter(element);
    await screen.findByRole("heading", { name: "Members" });
    expect(screen.queryByRole("link")).toBeNull();
  });
});
