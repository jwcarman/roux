// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { notFound, pageOf, paletteOf, server, serverError, stale } from "@jwcarman/roux-web/testing";
import type { Detail } from "../../../contract.gen";
import { ITEMS_READ, ITEMS_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ITEM: Detail = {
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
  assigneeIds: ["u-2", "u-9"],
  // The active team, then Kay, still on the item since being deactivated: inactive, shown but not offered.
  people: [
    { value: "id-1", label: "Test User", inactive: false },
    { value: "u-2", label: "Grace Hopper", inactive: false },
    { value: "u-9", label: "Kay Antonelli", inactive: true },
  ],
  createdBy: "id-1",
  canDelete: true,
  canEdit: true,
};

let saved: unknown[];
let deleted: number;

function serve(item: Detail) {
  server.use(
    http.get("/api/queries/item", () => HttpResponse.json(item)),
    http.get("/api/queries/items", () => HttpResponse.json(pageOf([], { pageIndex: 0, pageSize: 20 }))),
    http.get("/api/queries/itemCounts", () => HttpResponse.json({ open: 0, overdue: 0, today: 0, anyOverdue: false })),
    http.get("/api/queries/assignable", () => HttpResponse.json({ people: item.people })),
  );
}

beforeEach(() => {
  saved = [];
  deleted = 0;
  document.cookie = "XSRF-TOKEN=token";
  serve(ITEM);
  server.use(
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
  it("shows the item in its form, with whoever was deactivated since marked, and a way back to the list", async () => {
    await open();
    expect(await screen.findByLabelText(/^Title/)).toHaveValue("Draft the agenda");
    expect(screen.getByLabelText(/^Day/)).toHaveValue("2026-11-25");
    expect(screen.getByLabelText(/^Time/)).toHaveValue("10:30");
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("two pages");
    expect(screen.getByRole("spinbutton", { name: /^Estimate/ })).toHaveValue("45");
    expect(screen.getByLabelText(/^Cost/)).toHaveValue("450.00");
    expect(screen.getByRole("button", { name: "Remove Grace Hopper" })).toBeInTheDocument();
    expect(screen.getByText("Kay Antonelli (inactive)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Test User" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All items" })).toHaveAttribute("href", "/items");
  });

  it("saves from the version it was read at, after replacing someone deactivated", async () => {
    const { user } = await open();
    await screen.findByLabelText(/^Title/);
    await user.click(screen.getByRole("button", { name: "Remove Kay Antonelli (inactive)" }));
    await user.click(screen.getByRole("combobox", { name: "Assigned to" }));
    await user.click(await screen.findByRole("option", { name: "Test User" }));
    const estimate = screen.getByRole("spinbutton", { name: /^Estimate/ });
    await user.clear(estimate);
    await user.type(estimate, "90");
    const cost = screen.getByLabelText(/^Cost/);
    await user.clear(cost);
    await user.type(cost, "12.5");
    await user.click(screen.getByRole("checkbox", { name: "Done" }));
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

  it("saves again from the version its last save made", async () => {
    let current: Detail = ITEM;
    server.use(
      http.get("/api/queries/item", () => HttpResponse.json(current)),
      http.post("/api/commands/updateItem", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        saved.push(body);
        current = { ...current, ...body, version: current.version + 1 };
        return HttpResponse.json({ result: current, events: ["itemsChanged"] });
      }),
    );
    const { user } = await open();
    const title = screen.getByLabelText(/^Title/);
    await user.type(title, "!");
    await user.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    await screen.findByRole("heading", { name: "Draft the agenda!" });

    await user.type(title, "?");
    await user.click(screen.getByRole("button", { name: "Save item" }));

    await waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1]).toMatchObject({ title: "Draft the agenda!?", version: 5 });
  });

  it("says so when someone else changed the item first", async () => {
    server.use(http.post("/api/commands/updateItem", () => stale()));
    const { user } = await open();
    await user.type(await screen.findByLabelText(/^Title/), "!");
    await user.click(screen.getByRole("button", { name: "Save item" }));
    expect(await screen.findByText("This record changed since you loaded it")).toBeInTheDocument();
  });

  it("shows no form to someone who may only read items", async () => {
    serve({ ...ITEM, canEdit: false });
    await open({ permissions: [ITEMS_READ] });
    expect(screen.queryByLabelText(/^Title/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save item" })).toBeNull();
  });

  it("deletes the item, once asked, and goes back to the list", async () => {
    const { user, router } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const question = await screen.findByRole("alertdialog", { name: "Delete this item?" });
    expect(within(question).getByText("It is gone for everyone on the team.")).toBeInTheDocument();
    expect(paletteOf(within(question).getByRole("button", { name: "Delete" }))).toBe("red");
    await user.click(within(question).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/items"));
    expect(deleted).toBe(1);
    expect(await screen.findByText("Item deleted")).toBeInTheDocument();
  });

  it("deletes nothing when the question is cancelled", async () => {
    const { user } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(deleted).toBe(0);
  });

  it("says so when the delete is refused", async () => {
    server.use(http.post("/api/commands/deleteItem", () => serverError()));
    const { user, router } = await open();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const question = await screen.findByRole("alertdialog");
    await user.click(within(question).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/items/i-1");
  });

  it("offers Delete only to the item's author or an owner", async () => {
    serve({ ...ITEM, canDelete: false });
    await open();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("shows an item with no time as a blank Time", async () => {
    serve({ ...ITEM, at: null });
    await open();
    expect(await screen.findByLabelText<HTMLInputElement>(/^Time/)).toHaveValue("");
  });

  it("saves a cleared Time as no time, all day", async () => {
    const { user } = await open();
    await user.clear(await screen.findByLabelText(/^Time/));
    await user.click(screen.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ at: null });
  });

  it("says so when the item does not exist", async () => {
    server.use(http.get("/api/queries/item", () => notFound("No such item")));
    renderRoute("/items/i-1", WRITER);
    expect(await screen.findByText("No such item")).toBeInTheDocument();
  });

  it("says so, with a retry, when the item cannot be loaded", async () => {
    server.use(http.get("/api/queries/item", () => serverError()));
    renderRoute("/items/i-1", WRITER);
    expect(await screen.findByText("Could not load this")).toBeInTheDocument();
  });
});
