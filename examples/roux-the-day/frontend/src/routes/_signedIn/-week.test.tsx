// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server, serverError } from "@jwcarman/roux-web/testing";
import type { ItemRow } from "../../contract.gen";
import { ITEMS_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

// The organization's week starts on Sunday: the week of Wednesday 2 December is 29 November to 5 December.
const ITEMS: ItemRow[] = [
  {
    id: "i-1",
    title: "Draft the agenda",
    day: "2026-11-30",
    at: "10:30",
    status: "Open",
    assigneeNames: ["Ada Lovelace"],
    version: 0,
  },
  {
    id: "i-2",
    title: "Send the invitations",
    day: "2026-11-30",
    at: null,
    status: "Done",
    assigneeNames: ["Test User"],
    version: 1,
  },
  {
    id: "i-3",
    title: "Order the venue",
    day: "2026-12-04",
    at: null,
    status: "Open",
    assigneeNames: ["Grace Hopper"],
    version: 0,
  },
];

let requests: URLSearchParams[];
let answer: () => Response;

beforeEach(() => {
  requests = [];
  answer = () => HttpResponse.json(pageOf(ITEMS, { pageIndex: 0, pageSize: 100 }));
  server.use(
    http.get("/api/queries/items", ({ request }) => {
      requests.push(new URL(request.url).searchParams);
      return answer();
    }),
  );
});

const latest = () => Object.fromEntries(requests[requests.length - 1]);
const day = (label: string) => screen.getByRole("region", { name: label });

describe("/week", () => {
  it("shows the week, each item under its day, asking for that week's every item", async () => {
    renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });

    expect(await screen.findByRole("heading", { name: "Nov 29 – Dec 5, 2026" })).toBeInTheDocument();
    await screen.findByRole("link", { name: "Draft the agenda" });
    expect(latest()).toEqual({
      from: "2026-11-29",
      to: "2026-12-05",
      assignee: "anyone",
      pageIndex: "0",
      pageSize: "100",
    });
    const monday = day("Monday, November 30");
    expect(within(monday).getByRole("link", { name: "Draft the agenda" })).toHaveAttribute("href", "/items/i-1");
    expect(within(monday).getByText("10:30 AM")).toBeInTheDocument();
    expect(within(monday).getByText("All day")).toBeInTheDocument();
    expect(within(monday).getByText("Send the invitations").closest("li")).toHaveAttribute("data-tone", "success");
    expect(within(day("Friday, December 4")).getByRole("link", { name: "Order the venue" })).toBeInTheDocument();
    expect(within(day("Tuesday, December 1")).getByText("Nothing planned")).toBeInTheDocument();
  });

  it("shows only the caller's items when Mine is chosen, in the URL", async () => {
    const { router } = renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });
    const user = userEvent.setup();
    await screen.findByRole("link", { name: "Draft the agenda" });
    await user.click(screen.getByRole("button", { name: "Mine" }));
    await waitFor(() => expect(latest().assignee).toBe("me"));
    expect(router.state.location.search).toEqual({ week: "2026-12-02", whose: "me" });
  });

  it("moves to the next week, in the URL", async () => {
    const { router } = renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Nov 29 – Dec 5, 2026" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Dec 6 – 12, 2026" })).toBeInTheDocument();
    await waitFor(() => expect(latest()).toMatchObject({ from: "2026-12-06", to: "2026-12-12" }));
    expect(router.state.location.search).toEqual({ week: "2026-12-09" });
  });

  it("asks for the month's whole weeks on Month", async () => {
    const { router } = renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });
    const user = userEvent.setup();
    await screen.findByRole("link", { name: "Draft the agenda" });
    await user.click(screen.getByRole("button", { name: "Month" }));
    expect(await screen.findByRole("heading", { name: "December 2026" })).toBeInTheDocument();
    await waitFor(() => expect(latest()).toMatchObject({ from: "2026-11-29", to: "2027-01-02" }));
    expect(router.state.location.search).toEqual({ week: "2026-12-02", view: "month" });
  });

  it("lays the week on the time grid with Grid, in the URL", async () => {
    const { router } = renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });
    const user = userEvent.setup();
    await screen.findByRole("link", { name: "Draft the agenda" });
    await user.click(screen.getByRole("button", { name: "Grid" }));
    const hours = await screen.findByRole("group", { name: "Hours" });
    expect(within(hours).getByRole("link", { name: "Draft the agenda" })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ week: "2026-12-02", layout: "timeGrid" });
  });

  it("opens on the view in the URL", async () => {
    renderRoute("/week?week=2026-12-02&view=agenda", { permissions: [ITEMS_READ] });
    expect(await screen.findByRole("button", { name: "Agenda" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says so when the week cannot be loaded", async () => {
    answer = () => serverError();
    renderRoute("/week?week=2026-12-02", { permissions: [ITEMS_READ] });
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Draft the agenda" })).toBeNull();
  });

  it("sends someone who may not read items Home, without asking for the week", async () => {
    const { router } = renderRoute("/week", { permissions: [] });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(requests).toEqual([]);
  });
});
