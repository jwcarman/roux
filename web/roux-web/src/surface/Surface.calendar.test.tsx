// @vitest-environment jsdom
import { DataModel } from "@a2ui/web_core";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceJson } from "../a2ui";
import { setOrganization, testOrganization } from "../organization/organization";
import { pageOf } from "../testing/pages";
import { renderWithProviders } from "../testing/render";
import { renderInRouter } from "../testing/router";
import { server } from "../testing/server";
import { surfaces, type Ref } from "./bind";
import { Surface } from "./Surface";
import type { Pagination } from "./values";
import { contract, type Commands, type Queries, type Shaped } from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });

// Today is Monday 2026-06-15; weeks start on Sunday.
const ROWS = [
  { id: "1", day: "2026-06-15", at: "09:00", title: "Standup", assigneeNames: [], status: "open" },
  { id: "2", day: "2026-06-16", at: null, title: "Offsite", assigneeNames: [], status: "open" },
];

const week = (extra: Record<string, unknown> = {}): SurfaceJson => ({
  id: "week",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["calendar", "add"] },
    {
      id: "calendar",
      component: "Calendar",
      rows: at("/items"),
      views: ["week", "month"],
      date: at("/week"),
      view: at("/view"),
      from: at("/itemsArgs/from"),
      to: at("/itemsArgs/to"),
      fields: { day: "day", time: "at", title: "title" },
      ...extra,
    },
    { id: "add", component: "Button", label: "Add", action: { event: { name: "addItem" } } },
  ],
});

interface WeekData {
  items: { data: { day: string | null; at: string | null; title: string | null }[]; pagination: Pagination };
  itemsArgs: { from: string; to: string };
  week: string;
  view: string;
  layout: string;
}
interface WeekEvents {
  addItem: Record<string, never>;
}

type Args = (d: Ref<WeekData>) => { from?: Ref<string>; to?: Ref<string> };
const reads: Args = (d) => ({ from: d.itemsArgs.from, to: d.itemsArgs.to });

const binding = (args: Args = reads, rows: "query" | "local" = "query") =>
  surfaces<Queries, Commands>(contract).bind<Shaped<WeekData, WeekEvents>>(({ d, query, local, command }) => ({
    data: {
      items: rows === "query" ? query("items", args(d)) : local({ data: [], pagination: pageOf([], {}).pagination }),
      itemsArgs: local({ from: "", to: "" }),
      week: local(""),
      view: local("week"),
      layout: local("stacked"),
    },
    events: { addItem: command("addItem", () => ({ title: "New", day: "2026-06-15" })) },
  }));

/** Answers the items query from ROWS, recording each request's params; addItem succeeds. */
function answer() {
  const asked: URLSearchParams[] = [];
  server.use(
    http.get("/api/queries/items", ({ request }) => {
      const params = new URL(request.url).searchParams;
      asked.push(params);
      return HttpResponse.json(pageOf(ROWS, { pageIndex: 0, pageSize: 100 }));
    }),
    http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "3" }, events: ["ItemAdded"] })),
  );
  return asked;
}

const range = (params: URLSearchParams) => [params.get("from"), params.get("to"), params.get("pageSize")];

describe("a Calendar on a surface", () => {
  beforeEach(() => {
    document.cookie = "XSRF-TOKEN=t";
    setOrganization(testOrganization({ today: "2026-06-15" }));
  });

  it("fetches its range only once it knows it, every page of it", async () => {
    const asked = answer();
    renderInRouter(<Surface surface={week()} binding={binding()} />);
    expect(await screen.findByText("Standup")).toBeInTheDocument();
    expect(asked.map(range)).toEqual([["2026-06-14", "2026-06-20", "100"]]);
  });

  it("fetches the next range when it moves", async () => {
    const asked = answer();
    renderInRouter(<Surface surface={week()} binding={binding()} />);
    await screen.findByText("Standup");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(asked.map(range).at(-1)).toEqual(["2026-06-21", "2026-06-27", "100"]));
  });

  it("fetches the range again after a command its query depends on", async () => {
    const asked = answer();
    renderInRouter(<Surface surface={week()} binding={binding()} />);
    await screen.findByText("Standup");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(range(asked[1])).toEqual(["2026-06-14", "2026-06-20", "100"]);
  });

  describe("refuses a binding that can't work", () => {
    const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Without a router, as Surface's own refusal tests: a router would catch the throw in its error boundary.
    const show =
      (surface: SurfaceJson, bound = binding()) =>
      () =>
        renderWithProviders(<Surface surface={surface} binding={bound} />);

    it("rows that aren't a query's answer", () => {
      quiet();
      expect(show(week(), binding(reads, "local"))).toThrow(
        "calendar's rows are not a query's answer, so its range can't be fetched: bind them to a path and fill it with query(...) in the binding.",
      );
    });

    it("a query that doesn't read from", () => {
      quiet();
      expect(
        show(
          week(),
          binding((d) => ({ to: d.itemsArgs.to })),
        ),
      ).toThrow(
        'calendar writes from to /itemsArgs/from, but the items query doesn\'t read it, so the calendar would show the wrong days: pass from: d.itemsArgs.from to query("items", ...) in the binding.',
      );
    });

    it("a query that reads from from another path", () => {
      quiet();
      expect(
        show(
          week(),
          binding((d) => ({ from: d.week, to: d.itemsArgs.to })),
        ),
      ).toThrow("calendar writes from to /itemsArgs/from, but the items query doesn't read it");
    });

    it("a query that doesn't read to", () => {
      quiet();
      expect(
        show(
          week(),
          binding((d) => ({ from: d.itemsArgs.from })),
        ),
      ).toThrow("calendar writes to to /itemsArgs/to, but the items query doesn't read it");
    });

    it("a view switch with no path to write", () => {
      quiet();
      expect(show(week({ view: undefined }))).toThrow(
        'calendar offers 2 views, but its view is not a path, so its switch would do nothing: bind it, e.g. "view": {"@path": "/view"}.',
      );
    });

    it("a layout switch with no path to write", () => {
      quiet();
      expect(show(week({ layouts: ["stacked", "timeGrid"] }))).toThrow(
        'calendar offers 2 layouts, but its layout is not a path, so its switch would do nothing: bind it, e.g. "layout": {"@path": "/layout"}.',
      );
    });

    it("but not one view or one layout left unbound", async () => {
      answer();
      renderInRouter(
        <Surface surface={week({ views: ["week"], view: undefined, layouts: ["stacked"] })} binding={binding()} />,
      );
      expect(await screen.findByText("Standup")).toBeInTheDocument();
    });
  });
});

const urlBinding = () =>
  surfaces<Queries, Commands>(contract).bind<Shaped<WeekData, WeekEvents>>(({ d, query, local, url, none }) => ({
    data: {
      items: query("items", { from: d.itemsArgs.from, to: d.itemsArgs.to }),
      itemsArgs: local({ from: "", to: "" }),
      week: url("week", ""),
      view: url("view", "week"),
      layout: local("stacked"),
    },
    events: { addItem: none() },
  }));

describe("a path kept in the URL", () => {
  beforeEach(() => setOrganization(testOrganization({ today: "2026-06-15" })));

  const show = (path = "/") => renderInRouter(<Surface surface={week()} binding={urlBinding()} />, path);
  const search = (router: ReturnType<typeof show>["router"]) => router.state.location.search as Record<string, unknown>;

  it("starts from the URL's value", async () => {
    const asked = answer();
    show("/?week=2026-06-24");
    expect(await screen.findByRole("heading", { name: "Jun 21 – 27, 2026" })).toBeInTheDocument();
    expect(asked.map(range)).toEqual([["2026-06-21", "2026-06-27", "100"]]);
  });

  it("starts from the binding's value without one", async () => {
    answer();
    show();
    expect(await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" })).toBeInTheDocument();
  });

  it("writes a change to the URL, keeping its other parameters, and Back undoes it", async () => {
    answer();
    const { router } = show("/?whose=me");
    await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(search(router)).toEqual({ whose: "me", week: "2026-06-22" }));
    router.history.back();
    expect(await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" })).toBeInTheDocument();
    expect(search(router)).toEqual({ whose: "me" });
    // Back added no entry of its own: Forward still goes to the next week.
    router.history.forward();
    expect(await screen.findByRole("heading", { name: "Jun 21 – 27, 2026" })).toBeInTheDocument();
  });

  it("keeps both paths when one click writes two, as opening a day does", async () => {
    answer();
    const { router } = renderInRouter(
      <Surface surface={week({ views: ["week", "day"] })} binding={urlBinding()} />,
      "/?week=2026-06-24",
    );
    await screen.findByRole("heading", { name: "Jun 21 – 27, 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Thursday, June 25" }));
    expect(await screen.findByRole("heading", { name: "Thursday, June 25, 2026" })).toBeInTheDocument();
    await waitFor(() => expect(search(router)).toEqual({ week: "2026-06-25", view: "day" }));
    expect(screen.getByRole("heading", { name: "Thursday, June 25, 2026" })).toBeInTheDocument();
  });

  it("goes Back without loading the route again", async () => {
    answer();
    const { router } = show();
    await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(search(router)).toEqual({ week: "2026-06-22" }));
    let loads = 0;
    router.subscribe("onBeforeLoad", () => (loads += 1));
    router.history.back();
    expect(await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" })).toBeInTheDocument();
    await waitFor(() => expect(loads).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loads).toBe(1);
  });

  it("leaves its paths alone once the page is left", async () => {
    const asked = answer();
    const { router } = show("/?view=month");
    await screen.findByRole("heading", { name: "June 2026" });
    const fetched = asked.length;
    await router.navigate({ to: "/members" });
    expect(await screen.findByRole("heading", { name: "Members page" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "June 2026" })).toBeInTheDocument();
    expect(asked).toHaveLength(fetched);
    expect(router.state.location.pathname).toBe("/members");
  });

  it("writes nothing to another page's URL", async () => {
    answer();
    const { router } = show();
    await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" });
    await router.navigate({ to: "/members" });
    await screen.findByRole("heading", { name: "Members page" });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Jun 21 – 27, 2026" })).toBeInTheDocument();
    expect(router.state.location.href).toBe("/members");
  });

  it("leaves a path at its first value out of the URL", async () => {
    answer();
    const { router } = show("/?view=month");
    await screen.findByRole("heading", { name: "June 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Week" }));
    await waitFor(() => expect(router.state.location.href).toBe("/"));
  });

  it("keeps the URL in step after the surface is bound again", async () => {
    answer();
    function Rebound() {
      const [bound, rebind] = useState(urlBinding);
      return (
        <>
          <button type="button" onClick={() => rebind(urlBinding())}>
            Rebind
          </button>
          <Surface surface={week()} binding={bound} />
        </>
      );
    }
    const { router } = renderInRouter(<Rebound />);
    await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Rebind" }));
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(search(router)).toEqual({ week: "2026-06-22" }));
  });

  it("reads a boolean in the URL as text, and an object as nothing", async () => {
    answer();
    show(`/?week=true&view=${encodeURIComponent(JSON.stringify({ a: 1 }))}`);
    expect(await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" })).toBeInTheDocument();
  });

  it("reads a number in the URL as text", async () => {
    answer();
    show("/?week=20260624");
    expect(await screen.findByRole("heading", { name: "Jun 14 – 20, 2026" })).toBeInTheDocument();
  });
});

describe("a Calendar beside other queries", () => {
  beforeEach(() => setOrganization(testOrganization({ today: "2026-06-15" })));

  it("checks and fetches the query its rows are bound to, wherever it is in the binding", async () => {
    const asked = answer();
    server.use(http.get("/api/queries/counts", () => HttpResponse.json({ open: 2, overdue: 0, today: 0 })));
    const surface: SurfaceJson = {
      id: "week",
      data: {},
      components: [...week().components, { id: "open", component: "Text", text: at("/counts/open") }],
    };
    const bound = surfaces<Queries, Commands>(contract).bind<
      Shaped<WeekData & { counts: { open: number } }, WeekEvents>
    >(({ d, query, local, none }) => ({
      data: {
        counts: query("counts"),
        items: query("items", { from: d.itemsArgs.from, to: d.itemsArgs.to }),
        itemsArgs: local({ from: "", to: "" }),
        week: local(""),
        view: local("week"),
        layout: local("stacked"),
      },
      events: { addItem: none() },
    }));
    renderInRouter(<Surface surface={surface} binding={bound} />);
    expect(await screen.findByText("Standup")).toBeInTheDocument();
    expect(asked.map(range)).toEqual([["2026-06-14", "2026-06-20", "100"]]);
  });
});

interface ChoiceData {
  n: string;
  flag: string;
  shape: string;
}

describe("a URL's values, as text", () => {
  const chips = (id: string, options: string[]) => ({
    id,
    component: "FilterChips",
    label: id,
    value: at(`/${id}`),
    options: options.map((value) => ({ value, label: `${id} ${value}` })),
  });
  const choices: SurfaceJson = {
    id: "choices",
    data: {},
    components: [
      { id: "root", component: "Column", children: ["n", "flag", "shape"] },
      chips("n", ["1", "2"]),
      chips("flag", ["true", "false"]),
      chips("shape", ["round", "square"]),
    ],
  };
  const bound = () =>
    surfaces<Queries, Commands>(contract).bind<Shaped<ChoiceData, Record<string, never>>>(({ url }) => ({
      data: { n: url("n", "1"), flag: url("flag", "false"), shape: url("shape", "round") },
      events: {},
    }));
  const pressed = () =>
    screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true")
      .map((b) => b.textContent);

  it("reads a number and a boolean as their text, and an object as nothing", async () => {
    renderInRouter(
      <Surface surface={choices} binding={bound()} />,
      `/?n=2&flag=true&shape=${encodeURIComponent(JSON.stringify({ a: 1 }))}`,
    );
    await screen.findByRole("button", { name: "n 2" });
    expect(pressed()).toEqual(["n 2", "flag true", "shape round"]);
  });

  it("starts each path at the binding's value when the URL has none", async () => {
    renderInRouter(<Surface surface={choices} binding={bound()} />);
    await screen.findByRole("button", { name: "n 2" });
    expect(pressed()).toEqual(["n 1", "flag false", "shape round"]);
  });

  it("lets go of its paths when it leaves", async () => {
    const released: string[] = [];
    const subscribe = Object.getOwnPropertyDescriptor(DataModel.prototype, "subscribe")
      ?.value as DataModel["subscribe"];
    vi.spyOn(DataModel.prototype, "subscribe").mockImplementation(function (
      this: DataModel,
      path: string,
      onChange: (value: unknown) => void,
    ) {
      const subscription = subscribe.call(this, path, onChange);
      return {
        get value() {
          return subscription.value;
        },
        unsubscribe: () => {
          released.push(path);
          subscription.unsubscribe();
        },
      };
    });
    const view = renderInRouter(<Surface surface={choices} binding={bound()} />);
    await screen.findByRole("button", { name: "n 2" });
    view.unmount();
    expect(released).toEqual(expect.arrayContaining(["/n", "/flag", "/shape"]));
  });
});
