// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { notFound, pageOf, paletteOf, server, serverError, stale } from "@jwcarman/roux-web/testing";
import type { ItemDetail } from "../../../api";
import { ITEMS_READ, ITEMS_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ITEM: ItemDetail = {
  id: "i-1",
  title: "Draft the agenda",
  notes: "two pages",
  day: "2026-11-25",
  at: "10:30",
  done: false,
  estimate: 45,
  cost: { minorUnits: 45000, currency: "USD" },
  finishedAt: "2026-11-25T15:30:00Z",
  assigneeNames: ["Grace Hopper", "Kay Antonelli"],
  version: 4,
  assignees: [
    { id: "u-2", name: "Grace Hopper", active: true },
    { id: "u-9", name: "Kay Antonelli", active: false },
  ],
  createdBy: "id-1",
  canDelete: true,
};

const TEAM = [
  {
    id: "id-1",
    displayName: "Test User",
    email: "t@example.org",
    role: "OWNER",
    status: "ACTIVE",
  },
  {
    id: "u-2",
    displayName: "Grace Hopper",
    email: "g@example.org",
    role: "USER",
    status: "ACTIVE",
  },
];

let saved: unknown[];
let deleted: number;

function serve(item: ItemDetail) {
  server.use(
    http.get("/api/queries/item", () => HttpResponse.json(item)),
    http.get("/api/queries/items", () => HttpResponse.json(pageOf([], { pageIndex: 0, pageSize: 20 }))),
  );
}

beforeEach(() => {
  saved = [];
  deleted = 0;
  document.cookie = "XSRF-TOKEN=token";
  serve(ITEM);
  server.use(
    http.get("/api/roux/users", () => HttpResponse.json(pageOf(TEAM, { pageIndex: 0, pageSize: 100 }))),
    http.post("/api/commands/updateItem", async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      saved.push(body);
      return HttpResponse.json({ result: { ...ITEM, ...body, version: 5 }, events: ["itemsChanged"] });
    }),
    http.post("/api/commands/deleteItem", () => {
      deleted++;
      return HttpResponse.json({ result: { id: "i-1" }, events: ["itemsChanged"] });
    }),
  );
});

const WRITER = { permissions: [ITEMS_READ, ITEMS_WRITE] };

async function open(permissions = WRITER) {
  const rendered = renderRoute("/items/i-1", permissions);
  await screen.findByRole("heading", { name: "Draft the agenda" });
  return { ...rendered, user: userEvent.setup() };
}

describe("/items/$itemId", () => {
  it("shows the item in its form, with whoever was deactivated since marked", async () => {
    await open();
    expect(await screen.findByLabelText(/^Title/)).toHaveValue("Draft the agenda");
    expect(screen.getByLabelText(/^Day/)).toHaveValue("2026-11-25");
    expect(screen.getByLabelText(/^Time/)).toHaveValue("10:30");
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("two pages");
    expect(screen.getByRole("spinbutton", { name: /^Estimate/ })).toHaveValue("45");
    expect(screen.getByLabelText(/^Cost/)).toHaveValue("450.00");
    expect(screen.getByLabelText(/^Finished at/)).toHaveValue("2026-11-25T10:30");
    expect(screen.getByRole("button", { name: "Remove Grace Hopper" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Kay Antonelli (deactivated)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Test User" })).toBeNull();
    expect(screen.getByRole("link", { name: "All items" })).toHaveAttribute("href", "/items");
  });

  it("saves from the version it was read at, after replacing someone deactivated", async () => {
    const { user } = await open();
    await screen.findByLabelText(/^Title/);
    await user.click(screen.getByRole("button", { name: "Remove Kay Antonelli (deactivated)" }));
    await user.type(screen.getByRole("combobox", { name: /^Assigned to/ }), "us");
    await user.click(screen.getByRole("option", { name: "Test User" }));
    const estimate = screen.getByRole("spinbutton", { name: /^Estimate/ });
    await user.clear(estimate);
    await user.type(estimate, "90");
    const cost = screen.getByLabelText(/^Cost/);
    await user.clear(cost);
    await user.type(cost, "12.5");
    await user.click(screen.getByText("Done"));
    await user.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      id: "i-1",
      title: "Draft the agenda",
      notes: "two pages",
      day: "2026-11-25",
      at: "10:30",
      assigneeIds: ["u-2", "id-1"],
      estimate: 90,
      cost: { minorUnits: 1250, currency: "USD" },
      finishedAt: "2026-11-25T15:30:00Z",
      done: true,
      version: 4,
    });
    expect(await screen.findByText("Item saved")).toBeInTheDocument();
  });

  it("says so when someone else changed the item first", async () => {
    server.use(http.post("/api/commands/updateItem", () => stale()));
    const { user } = await open();
    await user.type(await screen.findByLabelText(/^Title/), "!");
    await user.click(screen.getByRole("button", { name: "Save item" }));
    expect(await screen.findByText("Could not save the item")).toBeInTheDocument();
  });

  it("shows no form to someone who may only read items", async () => {
    await open({ permissions: [ITEMS_READ] });
    expect(screen.queryByLabelText(/^Title/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save item" })).toBeNull();
  });

  it("deletes the item, once asked, and goes back to the list", async () => {
    const { user, router } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const question = await screen.findByRole("alertdialog", {
      name: "Delete Draft the agenda?",
    });
    expect(within(question).getByText("It is gone for everyone on the team.")).toBeInTheDocument();
    expect(paletteOf(within(question).getByRole("button", { name: "Delete" }))).toBe("red");
    await user.click(within(question).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/items"));
    expect(deleted).toBe(1);
    expect(await screen.findByText("Deleted Draft the agenda")).toBeInTheDocument();
  });

  it("deletes nothing when the question is cancelled", async () => {
    const { user } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(deleted).toBe(0);
  });

  it("says so when the delete is refused", async () => {
    server.use(http.post("/api/commands/deleteItem", () => serverError()));
    const { user } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const question = await screen.findByRole("alertdialog");
    await user.click(within(question).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Could not delete Draft the agenda")).toBeInTheDocument();
  });

  it("offers Delete only to the item's author or an owner", async () => {
    serve({ ...ITEM, canDelete: false });
    await open();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("shows an item with no time as a blank Time, with no All day box", async () => {
    serve({ ...ITEM, at: null });
    await open();
    expect(await screen.findByLabelText<HTMLInputElement>(/^Time/)).toHaveValue("");
    expect(screen.queryByRole("checkbox", { name: "All day" })).toBeNull();
  });

  it("saves a cleared Time as no time, all day", async () => {
    const { user } = await open();
    await user.clear(await screen.findByLabelText(/^Time/));
    await user.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ at: null });
  });

  it("is not found when the item does not exist", async () => {
    server.use(http.get("/api/queries/item", () => notFound("No such item")));
    renderRoute("/items/i-1", WRITER);
    expect(await screen.findByText("Item not found")).toBeInTheDocument();
  });

  it("shows the error page when the item cannot be loaded", async () => {
    server.use(http.get("/api/queries/item", () => serverError()));
    renderRoute("/items/i-1", WRITER);
    expect(await screen.findByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
  });
});
