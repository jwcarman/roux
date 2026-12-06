// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { pageOf } from "../../testing";
import { renderInRouter } from "../../testing/router";
import { startSurface } from "../testSurface";

// startSurface's organization: today is Monday 2026-06-15, and the week starts on Sunday.
const items = [
  { id: "m-1", day: "2026-06-15", at: "09:00", title: "Standup", status: "Open" },
  { id: "m-2", day: "2026-06-16", at: null, title: "Offsite", status: "Done" },
];

const calendar = (extra: Record<string, unknown> = {}) => [
  {
    id: "root",
    component: "Calendar",
    rows: { "@path": "/items" },
    views: ["week", "month", "day"],
    date: { "@path": "/week" },
    view: { "@path": "/view" },
    from: { "@path": "/itemsArgs/from" },
    to: { "@path": "/itemsArgs/to" },
    fields: { day: "day", time: "at", title: "title" },
    badge: { field: "status", tones: { Done: "success" } },
    link: { to: "/members/$memberId", params: { memberId: "id" } },
    emptyText: "Nothing planned",
    ...extra,
  },
];

function show(data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const surface = startSurface(calendar(extra), {
    items: pageOf(items, {}),
    week: "2026-06-17",
    view: "week",
    itemsArgs: { from: "", to: "" },
    ...data,
  });
  renderInRouter(surface.element);
  return surface;
}

describe("Calendar", () => {
  it("draws the bound rows, linked and toned by their fields", async () => {
    show();
    const link = await screen.findByRole("link", { name: "Standup" });
    expect(link).toHaveAttribute("href", "/members/m-1");
    expect(screen.getByText("Offsite").closest("li")).toHaveAttribute("data-tone", "success");
    // No tone: the theme's own palette, inherited, not one of the tones.
    expect(screen.getByText("Standup").closest("li")).not.toHaveAttribute("data-tone");
  });

  it("writes its range for the query on first render and after each move", async () => {
    const surface = show();
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-06-14", to: "2026-06-20" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(surface.read("/week")).toBe("2026-06-24");
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-06-21", to: "2026-06-27" }));
  });

  it("writes the view it switches to, and the month's range", async () => {
    const surface = show();
    await userEvent.click(await screen.findByRole("button", { name: "Month" }));
    expect(surface.read("/view")).toBe("month");
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-05-31", to: "2026-07-04" }));
  });

  it("starts an empty date at today, writing the range around it", async () => {
    const surface = show({ week: "" });
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-06-14", to: "2026-06-20" }));
  });

  it("follows a date the app writes", async () => {
    const surface = show();
    await screen.findByText("Standup");
    surface.write("/week", "2026-07-01");
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-06-28", to: "2026-07-04" }));
  });

  it("writes the layout it switches to", async () => {
    const surface = show({ layout: "stacked" }, { layouts: ["stacked", "timeGrid"], layout: { "@path": "/layout" } });
    await userEvent.click(await screen.findByRole("button", { name: "Grid" }));
    expect(surface.read("/layout")).toBe("timeGrid");
  });

  it("says nothing of a cap when the range is all there", async () => {
    show();
    await screen.findByText("Standup");
    expect(screen.queryByText("Showing the first 1,000 items")).toBeNull();
  });

  it("says when the range is more than it fetched", async () => {
    show({ items: { data: items, pagination: { ...pageOf(items, {}).pagination, hasNext: true } } });
    expect(await screen.findByText("Showing the first 1,000 items")).toBeInTheDocument();
  });

  it("draws an empty week while its rows are not yet an answer", async () => {
    show({ items: undefined });
    expect(await screen.findAllByText("Nothing planned")).toHaveLength(7);
  });

  it("leaves out a row with no day", async () => {
    show({ items: pageOf([...items, { id: "m-3", day: null, at: null, title: "Someday", status: "Open" }], {}) });
    await screen.findByText("Standup");
    expect(screen.queryByText("Someday")).toBeNull();
  });

  it("draws every row all day without a time field, and a row with no id", async () => {
    show(
      { items: pageOf([{ day: "2026-06-15", at: "09:00", title: "Standup", status: "Open" }], {}) },
      {
        fields: { day: "day", title: "title" },
        view: { "@path": "/view" },
      },
    );
    const standup = await screen.findByText("Standup");
    expect(standup.closest("li")).toHaveTextContent("All dayStandup");
  });

  it("shows each row's time, and all day for a row without one", async () => {
    show();
    expect((await screen.findByText("Standup")).closest("li")).toHaveTextContent("9:00 AMStandup");
    expect(screen.getByText("Offsite").closest("li")).toHaveTextContent("All dayOffsite");
  });

  it("colours nothing for a badge with no tones", async () => {
    show({}, { badge: { field: "status" } });
    expect((await screen.findByText("Offsite")).closest("li")).not.toHaveAttribute("data-tone");
  });

  it("shows the otherwise of a rule-list emptyText on an empty day", async () => {
    show(
      { items: pageOf([], {}), busy: false },
      { emptyText: [{ if: { "@path": "/busy" }, then: "Busy" }, { then: "Free" }] },
    );
    expect(await screen.findAllByText("Free")).toHaveLength(7);
  });

  it("says Nothing planned on an empty day without its own empty text", async () => {
    show({ items: pageOf([], {}) }, { emptyText: undefined });
    expect(await screen.findAllByText("Nothing planned")).toHaveLength(7);
  });

  it("has no buttons to move when navigation is off", async () => {
    show({}, { navigation: false });
    await screen.findByText("Standup");
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("is still when nothing changes", async () => {
    const surface = show();
    await waitFor(() => expect(surface.read("/itemsArgs")).toEqual({ from: "2026-06-14", to: "2026-06-20" }));
    const writes: unknown[] = [];
    surface.watch("/itemsArgs/from", (value) => writes.push(value));
    await act(async () => {
      await Promise.resolve();
    });
    expect(writes).toEqual([]);
  });
});
