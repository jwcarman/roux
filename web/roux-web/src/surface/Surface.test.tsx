// @vitest-environment jsdom
import { z } from "zod";
import { DataModel } from "@a2ui/web_core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onSessionLost } from "../api/client";
import type { SurfaceJson } from "../a2ui";
import { AppShell } from "../navigation/AppShell";
import { rulesFor } from "../testing/css";
import type { ConfirmOptions } from "../feedback";
import { Toaster, toaster } from "../feedback/toaster";
import { invalidFields, serverError, stale } from "../testing/problems";
import { pageOf } from "../testing/pages";
import { renderWithProviders } from "../testing/render";
import { renderInRouter } from "../testing/router";
import { server } from "../testing/server";
import { surfaces, type Binding, type Ref, type Step } from "./bind";
import type { Pagination } from "./values";
import { Surface } from "./Surface";
import {
  commandSchemas,
  contract,
  type AddItem,
  type Commands,
  type ItemRow,
  type Queries,
  type Shaped,
} from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });

const items: SurfaceJson = {
  id: "items",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["open", "filters", "table", "addForm", "supplier", "period"] },
    { id: "open", component: "Stat", label: "Open", value: at("/counts/open") },
    { id: "filters", component: "Row", children: ["search", "status"] },
    { id: "search", component: "TextField", label: "Search", value: at("/itemsArgs/search") },
    {
      id: "status",
      component: "Select",
      label: "Status",
      value: at("/itemsArgs/status"),
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    {
      id: "table",
      component: "DataTable",
      rows: at("/items"),
      pageIndex: at("/itemsArgs/pageIndex"),
      sortBy: at("/itemsArgs/sortBy"),
      sortDirection: at("/itemsArgs/sortDirection"),
      columns: [{ header: "Title", field: "title", sort: "TITLE" }],
    },
    { id: "addForm", component: "Form", child: "addFields", submit: "add", actions: ["add"] },
    { id: "addFields", component: "Column", children: ["draftTitle", "draftDay", "draftNotes"] },
    { id: "draftTitle", component: "TextField", label: "Title", value: at("/draft/title") },
    { id: "draftDay", component: "DateTimeInput", label: "Day", type: "date", value: at("/draft/day") },
    { id: "draftNotes", component: "TextField", label: "Notes", value: at("/draft/notes") },
    {
      id: "add",
      component: "Button",
      label: "Add item",
      action: {
        event: {
          name: "addItem",
          context: { title: at("/draft/title"), day: at("/draft/day"), notes: at("/draft/notes") },
        },
      },
    },
    {
      id: "supplier",
      component: "Button",
      label: "Save supplier",
      variant: "outline",
      action: { event: { name: "saveSupplier", context: { title: "   ", colour: "red" } } },
    },
    { id: "period", component: "Text", text: at("/errors/period/from") },
  ],
};

// What surfaceTypes would generate for the surface above.
interface ItemsData {
  counts: { open: number };
  itemsArgs: { search: string; status: string; pageIndex: number; sortBy: string; sortDirection: string };
  items: { data: { title: string | null }[]; pagination: Pagination };
  draft: { title: string; day: string; notes: string };
  errors: { period: { from: string } };
}
interface ItemsEvents {
  addItem: { title: string; day: string; notes: string | null };
  saveSupplier: Record<string, never>;
}

// The binder is made in each test, not once for the file: a mutant of surfaces() must reach every test.
const bind: ReturnType<typeof surfaces<Queries, Commands>>["bind"] = (spec) =>
  surfaces<Queries, Commands>(contract).bind(spec);

/** A draft that passes addItem's rules, so a click sends it. */
const emptyDraft = { title: "Milk", day: "2026-11-27", notes: "" };
const noErrors = { period: { from: "" } };

/** The table's paging paths, which its query must read (else Surface refuses the binding). */
const paged = (d: Ref<ItemsData>) => ({
  pageIndex: d.itemsArgs.pageIndex,
  sortBy: d.itemsArgs.sortBy,
  sortDirection: d.itemsArgs.sortDirection,
});

// The items, as cards: a query that fills no table may page however it likes.
const cards: SurfaceJson = {
  id: "cards",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["filters", "list"] },
    { id: "filters", component: "Row", children: ["status"] },
    {
      id: "status",
      component: "Select",
      label: "Status",
      value: at("/itemsArgs/status"),
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    { id: "list", component: "CardList", rows: at("/items"), title: "title", lines: [] },
  ],
};

function itemsBinding(options: { draft?: { title: string; day: string }; confirm?: ConfirmOptions } = {}): Binding {
  return bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command, none }) => ({
    data: {
      counts: query("counts"),
      items: query("items", {
        status: d.itemsArgs.status,
        search: d.itemsArgs.search,
        pageIndex: d.itemsArgs.pageIndex,
        sortBy: d.itemsArgs.sortBy,
        sortDirection: d.itemsArgs.sortDirection,
        pageSize: 2,
      }),
      itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "TITLE", sortDirection: "ASC" }),
      draft: local({ ...emptyDraft, ...options.draft }),
      errors: local(noErrors),
    },
    events: {
      addItem: command("addItem", (item) => ({ title: item.title, day: item.day, notes: item.notes }), {
        ...(options.confirm ? { confirm: options.confirm } : {}),
        onSuccess: [{ set: d.itemsArgs.pageIndex, value: 0 }, { reset: d.draft }, { toast: "Item added" }],
      }),
      saveSupplier: none(),
    },
  }));
}

const row = (title: string, status = "open"): ItemRow => ({
  id: title,
  day: "2026-11-26",
  at: null,
  title,
  assigneeNames: [],
  status,
});
const rows = [row("Apples"), row("Bread"), row("Cheese"), row("Dates"), row("Eggs")];

/** A gate a handler waits at until the test opens it. */
function gate() {
  let open = () => undefined as void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => act(() => open()) };
}

/** Answers items over `rows` and counts, recording each items request's params. */
function answerQueries(options: { open?: () => number } = {}) {
  const asked: URLSearchParams[] = [];
  server.use(
    http.get("/api/queries/items", ({ request }) => {
      const params = new URL(request.url).searchParams;
      asked.push(params);
      const matching = rows.filter((r) => r.status === (params.get("status") ?? "open"));
      return HttpResponse.json(
        pageOf(matching, { pageIndex: Number(params.get("pageIndex")), pageSize: Number(params.get("pageSize")) }),
      );
    }),
    http.get("/api/queries/counts", () => HttpResponse.json({ open: options.open?.() ?? 5, overdue: 0, today: 0 })),
  );
  return asked;
}

function renderItems(binding = itemsBinding()) {
  return renderWithProviders(
    <>
      <Surface surface={items} binding={binding} />
      <Toaster />
    </>,
  );
}

describe("Surface", () => {
  beforeEach(() => {
    document.cookie = "XSRF-TOKEN=t";
  });

  afterEach(() => act(() => toaster.remove()));

  it("rendersTheSurfaceWithItsLocalValues", async () => {
    answerQueries();
    renderItems(itemsBinding({ draft: { title: "Milk", day: "2026-11-27" } }));
    expect(await screen.findByLabelText(/^Title/)).toHaveValue("Milk");
    expect(screen.getByLabelText(/^Day/)).toHaveValue("2026-11-27");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("Open");
  });

  it("sitsInItsAppShellsOneColumn", async () => {
    answerQueries();
    renderWithProviders(
      <AppShell app={{ name: "App", roles: [], nav: [] }} permissions={[]} appName="App">
        <Surface surface={items} binding={itemsBinding()} />
      </AppShell>,
    );
    await screen.findByLabelText(/^Title/);
    expect(rulesFor(screen.getByRole("main"))).toContain("max-width:var(--chakra-sizes-6xl)");
  });

  it("fillsAPathFromItsQuery", async () => {
    answerQueries({ open: () => 7 });
    renderItems();
    expect(await screen.findByText("Apples")).toBeInTheDocument();
    expect(screen.getByText("Bread")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
  });

  it("refetchesWhenAnArgPathChanges", async () => {
    const asked = answerQueries();
    renderItems();
    await screen.findByText("Apples");
    expect(asked.at(-1)?.toString()).toBe("status=open&search=&pageIndex=0&sortBy=TITLE&sortDirection=ASC&pageSize=2");

    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));

    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("done"));
    expect(await screen.findByText("Nothing yet")).toBeInTheDocument();
  });

  it("aFilterChangeResetsThePageIndex", async () => {
    const asked = answerQueries();
    renderItems();
    await screen.findByText("Apples");
    await userEvent.click(screen.getByLabelText("Next page"));
    expect(await screen.findByText("Cheese")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Next page"));
    expect(await screen.findByText("Eggs")).toBeInTheDocument();
    expect(asked.at(-1)?.get("pageIndex")).toBe("2");

    await userEvent.type(screen.getByLabelText("Search"), "a");

    await waitFor(() => expect(asked.at(-1)?.get("search")).toBe("a"));
    expect(asked.at(-1)?.get("pageIndex")).toBe("0");
    expect(asked.some((params) => params.get("search") === "a" && params.get("pageIndex") === "2")).toBe(false);
    expect(await screen.findByText("Apples")).toBeInTheDocument();
  });

  it("aChangeToThePageIndexAloneKeepsIt", async () => {
    const asked = answerQueries();
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByLabelText("Next page"));

    expect(await screen.findByText("Cheese")).toBeInTheDocument();
    expect(asked.at(-1)?.get("pageIndex")).toBe("1");
  });

  it("aWrittenPageIndexStaysWhenAFilterChanges", async () => {
    const asked = answerQueries();
    const binding = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command, none }) => ({
      data: {
        counts: query("counts"),
        items: query("items", { status: d.itemsArgs.status, pageIndex: 1, pageSize: 2 }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
        draft: local(emptyDraft),
        errors: local(noErrors),
      },
      events: { addItem: command("addItem", (item) => item), saveSupplier: none() },
    }));
    renderWithProviders(<Surface surface={cards} binding={binding} />);
    expect(await screen.findByText("Cheese")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));

    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("done"));
    expect(asked.at(-1)?.get("pageIndex")).toBe("1");
  });

  it("showsASkeletonUntilTheFirstAnswer", async () => {
    const answer = gate();
    answerQueries();
    server.use(
      http.get("/api/queries/items", async () => {
        await answer.opened;
        return HttpResponse.json(pageOf(rows, { pageIndex: 0, pageSize: 2 }));
      }),
    );
    const { client } = renderItems();

    expect(await screen.findByRole("status", { name: "Loading" })).toBeInTheDocument();
    // The counts are in, but the items are not: still loading.
    await waitFor(() => expect(client.getQueryData(["queries", "counts", {}])).toBeDefined());
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Title/)).not.toBeInTheDocument();

    answer.open();

    expect(await screen.findByText("Apples")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading" })).not.toBeInTheDocument();
  });

  it("keepsThePreviousPageWhileTheNextLoads", async () => {
    const next = gate();
    answerQueries();
    server.use(
      http.get("/api/queries/items", async ({ request }) => {
        const pageIndex = Number(new URL(request.url).searchParams.get("pageIndex"));
        if (pageIndex > 0) await next.opened;
        return HttpResponse.json(pageOf(rows, { pageIndex, pageSize: 2 }));
      }),
    );
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByLabelText("Next page"));

    expect(screen.getByText("Apples")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading" })).not.toBeInTheDocument();
    next.open();
    expect(await screen.findByText("Cheese")).toBeInTheDocument();
  });

  it("showsAnInlineErrorWithRetry", async () => {
    let calls = 0;
    let counts = 0;
    answerQueries({ open: () => ++counts });
    server.use(
      http.get("/api/queries/items", () =>
        ++calls === 1 ? serverError() : HttpResponse.json(pageOf(rows, { pageIndex: 0, pageSize: 2 })),
      ),
    );
    renderItems();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load this");
    expect(alert).toHaveTextContent("Something went wrong");
    expect(screen.queryByRole("status", { name: "Loading" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Apples")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // Retry asks again only for what failed.
    expect(counts).toBe(1);
  });

  it("saysALinkThatNoLongerWorksIsGoneWithNoRetry", async () => {
    answerQueries();
    server.use(
      http.get("/api/queries/items", () =>
        HttpResponse.json(
          { title: "Gone", status: 410, detail: "This link no longer works: ask whoever sent it for a new one" },
          { status: 410, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    renderItems();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This link no longer works");
    expect(alert).toHaveTextContent("ask whoever sent it for a new one");
    expect(alert).not.toHaveTextContent("Could not load this");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("aLaterFailureKeepsWhatItShowsBesideTheError", async () => {
    answerQueries();
    renderItems();
    await screen.findByText("Apples");
    server.use(http.get("/api/queries/items", () => serverError()));

    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this");
    expect(screen.getByText("Apples")).toBeInTheDocument();
  });

  it("runsTheCommandWithAnIdempotencyKeyHeader", async () => {
    answerQueries();
    const sent: Request[] = [];
    server.use(
      http.post("/api/commands/addItem", ({ request }) => {
        sent.push(request.clone());
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "Milk", day: "2026-11-27" } }));
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(new URL(sent[0].url).search).toBe("");
    expect(sent[0].headers.get("Idempotency-Key")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(sent[0].headers.get("X-XSRF-TOKEN")).toBe("t");
    await expect(sent[0].json()).resolves.toEqual({ title: "Milk", day: "2026-11-27", notes: null });
  });

  it("asksBeforeACommandWithAConfirmAndSendsOnlyOnceConfirmed", async () => {
    answerQueries();
    const sent: unknown[] = [];
    server.use(
      http.post("/api/commands/addItem", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    const confirm = { title: "Add Milk?", message: "It goes on today's list.", confirmLabel: "Add", destructive: true };
    renderItems(itemsBinding({ draft: { title: "Milk", day: "2026-11-27" }, confirm }));
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));
    const asking = await screen.findByRole("alertdialog", { name: "Add Milk?" });
    expect(asking).toHaveTextContent("It goes on today's list.");
    await userEvent.click(within(asking).getByRole("button", { name: "Cancel" }));
    expect(sent).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));
    await userEvent.click(await screen.findByRole("button", { name: "Add" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(await screen.findByText("Item added")).toBeInTheDocument();
  });

  it("aDoubleClickRunsOneCommand", async () => {
    answerQueries();
    const answer = gate();
    let commands = 0;
    server.use(
      http.post("/api/commands/addItem", async () => {
        commands++;
        await answer.opened;
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "Milk", day: "2026-11-27" } }));
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.dblClick(add);
    await waitFor(() => expect(commands).toBe(1));
    answer.open();

    expect(await screen.findByText("Item added")).toBeInTheDocument();
    expect(commands).toBe(1);
  });

  it("aRetryReusesTheKey", async () => {
    answerQueries();
    const keys: (string | null)[] = [];
    server.use(
      http.post("/api/commands/addItem", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        return keys.length === 1 ? serverError() : HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "Milk", day: "2026-11-27" } }));
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.click(add);
    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    await userEvent.click(add);
    expect(await screen.findByText("Item added")).toBeInTheDocument();
    await userEvent.click(add);
    await waitFor(() => expect(keys).toHaveLength(3));

    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it("refetchesTheQueriesThatDependOnTheEvents", async () => {
    let open = 5;
    const asked = answerQueries({ open: () => open });
    server.use(
      http.post("/api/commands/addItem", () => {
        open = 6;
        return HttpResponse.json({ result: { id: "i1" }, events: ["ItemAdded"] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "", day: "2026-11-26" } }));
    await screen.findByText("Apples");
    await userEvent.type(screen.getByLabelText(/^Title/), "Milk");
    await userEvent.clear(screen.getByLabelText(/^Day/));
    await userEvent.type(screen.getByLabelText(/^Day/), "2026-11-27");
    await userEvent.click(screen.getByLabelText("Next page"));
    await screen.findByText("Cheese");
    const before = asked.length;

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    // The toast is the last step: by then the counts are refetched, the page is back to 0 and the draft is reset.
    expect(await screen.findByText("Item added")).toBeInTheDocument();
    expect(screen.getByText("6")).toBeInTheDocument();
    expect(asked.length).toBeGreaterThan(before);
    expect(screen.getByLabelText(/^Title/)).toHaveValue("");
    expect(screen.getByLabelText(/^Day/)).toHaveValue("2026-11-26");
    expect(await screen.findByText("Apples")).toBeInTheDocument();
  });

  it("leavesTheQueriesThatDependOnOtherEvents", async () => {
    let counts = 0;
    answerQueries({ open: () => ++counts });
    const refetching = {
      ...contract,
      queries: { ...contract.queries, counts: { kind: "lookup", dependsOn: ["SomethingElse"] } as const },
    };
    const binding = surfaces<Queries, Commands>(refetching).bind<Shaped<ItemsData, ItemsEvents>>(
      ({ d, query, local, command, none }) => ({
        data: {
          counts: query("counts"),
          items: query("items", { ...paged(d), pageSize: 2 }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: {
          addItem: command("addItem", (item) => item, { onSuccess: [{ toast: "Item added" }] }),
          saveSupplier: none(),
        },
      }),
    );
    server.use(http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "i1" }, events: [] })));
    renderItems(binding);
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Item added")).toBeInTheDocument();
    expect(counts).toBe(1);
  });

  it("aServerViolationShowsUnderItsFieldAndTheNextSubmitReplacesIt", async () => {
    answerQueries();
    let attempts = 0;
    server.use(
      http.post("/api/commands/addItem", () =>
        ++attempts === 1
          ? invalidFields({ title: "Another item has this title" })
          : HttpResponse.json({ result: { id: "i1" }, events: [] }),
      ),
    );
    renderItems();
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.click(add);

    expect(await screen.findByText("Another item has this title")).toBeInTheDocument();
    expect(screen.queryByText("Could not save")).not.toBeInTheDocument();

    await userEvent.click(add);

    expect(await screen.findByText("Item added")).toBeInTheDocument();
    expect(screen.queryByText("Another item has this title")).not.toBeInTheDocument();
  });

  it("anEditClearsTheFieldsServerError", async () => {
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => invalidFields({ title: "Another item has this title" })));
    renderItems();
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.click(add);
    expect(await screen.findByText("Another item has this title")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/^Title/), "s");
    expect(screen.queryByText("Another item has this title")).not.toBeInTheDocument();

    // The same message again, after the edit: it shows again.
    await userEvent.click(add);
    expect(await screen.findByText("Another item has this title")).toBeInTheDocument();
  });

  it("aFieldProblemWithNoPlaceOnTheSurfaceIsAToast", async () => {
    answerQueries();
    server.use(
      http.post("/api/commands/addItem", () =>
        invalidFields({ title: "Another item has this title", "assignee.id": "No such person" }),
      ),
    );
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(screen.getByText(/The request has invalid fields\s+assignee\.id: No such person/)).toBeInTheDocument();
    expect(screen.getByText("Another item has this title")).toBeInTheDocument();
  });

  it("aViolationNoFieldFeedsIsTheFailureToastAndTheFieldsStayClean", async () => {
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => invalidFields({ version: "Must not be empty" })));
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(screen.getByText(/The request has invalid fields\s+version: Must not be empty/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/)).not.toHaveAttribute("aria-invalid", "true");
  });

  it("aBuildThatThrowsSaysSoAndSendsNothing", async () => {
    answerQueries();
    let sent = false;
    server.use(
      http.post("/api/commands/addItem", () => {
        sent = true;
        return HttpResponse.json({ result: {}, events: [] });
      }),
    );
    const throwing = bind<Shaped<ItemsData, ItemsEvents>>(({ local, query, d, command, none }) => ({
      data: {
        counts: query("counts"),
        items: query("items", {
          status: d.itemsArgs.status,
          search: d.itemsArgs.search,
          pageIndex: d.itemsArgs.pageIndex,
          sortBy: d.itemsArgs.sortBy,
          sortDirection: d.itemsArgs.sortDirection,
          pageSize: 2,
        }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "TITLE", sortDirection: "ASC" }),
        draft: local({ ...emptyDraft, title: "Milk", day: "2026-11-27" }),
        errors: local(noErrors),
      },
      events: {
        addItem: command("addItem", () => {
          throw new TypeError("item.at is null");
        }),
        saveSupplier: none(),
      },
    }));
    renderItems(throwing);
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText(`"addItem": its build threw: TypeError: item.at is null`)).toBeInTheDocument();
    expect(sent).toBe(false);
  });

  it("aServerViolationForAListsItemShowsUnderTheListsField", async () => {
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => invalidFields({ "title.0": "Not that one" })));
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Not that one")).toBeInTheDocument();
    expect(screen.queryByText("Could not save")).not.toBeInTheDocument();
  });

  it("aFieldTakesItsInputsRule", async () => {
    answerQueries();
    renderItems(itemsBinding({ draft: { title: "", day: "2026-11-27" } }));
    await screen.findByText("Apples");
    const title = screen.getByLabelText(/Title/);

    expect(title).toHaveAttribute("maxlength", "120");
    expect(title).toBeRequired();
    expect(screen.getByLabelText(/Notes/)).not.toBeRequired();
    await userEvent.click(title);
    await userEvent.tab();
    expect(screen.getByText("Must not be blank")).toBeInTheDocument();
  });

  it("theSubmitIsRefusedWhileAFieldBreaksItsRule", async () => {
    answerQueries();
    let sent = 0;
    server.use(
      http.post("/api/commands/addItem", () => {
        sent++;
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "", day: "2026-11-27" } }));
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Must not be blank")).toBeInTheDocument();
    expect(sent).toBe(0);
  });

  it("sendsTextTrimmedAndOptionalBlankTextAsNull", async () => {
    answerQueries();
    const bodies: unknown[] = [];
    server.use(
      http.post("/api/commands/addItem", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    renderItems(itemsBinding({ draft: { title: "  Milk  ", day: "2026-11-27" } }));
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() => expect(bodies).toEqual([{ title: "Milk", day: "2026-11-27", notes: null }]));
  });

  it("sendsAnInputWhoseSchemaIsNotOneOfRouxsRulesAsItsFieldHoldsIt", async () => {
    answerQueries();
    const bodies: unknown[] = [];
    server.use(
      http.post("/api/commands/addItem", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ result: { id: "i1" }, events: [] });
      }),
    );
    const plainNotes = {
      ...contract,
      commands: {
        ...contract.commands,
        addItem: { ...contract.commands.addItem, input: commandSchemas.addItem.extend({ notes: z.string() }) },
      },
    };
    const binding = surfaces<Queries, Commands>(plainNotes).bind<Shaped<ItemsData, ItemsEvents>>(
      ({ d, query, local, command, none }) => ({
        data: {
          counts: query("counts"),
          items: query("items", { ...paged(d), pageSize: 2 }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local({ ...emptyDraft, notes: "  as typed  " }),
          errors: local(noErrors),
        },
        events: { addItem: command("addItem", (item) => item), saveSupplier: none() },
      }),
    );
    renderItems(binding);
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() => expect(bodies).toEqual([{ title: "Milk", day: "2026-11-27", notes: "  as typed  " }]));
  });

  it("refetchesOnlyTheQueriesOnScreen", async () => {
    const asked = answerQueries();
    server.use(http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "i1" }, events: [] })));
    renderItems();
    await screen.findByText("Apples");
    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));
    await screen.findByText("Nothing yet");
    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Open" }));
    await screen.findByText("Apples");
    const before = asked.length;

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Item added")).toBeInTheDocument();
    const after = asked.slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((params) => params.get("status") === "open")).toBe(true);
  });

  it("placesEachProblemUnderTheFieldThatSendsItsInputAndTheFirstForAnInputWins", async () => {
    answerQueries();
    server.use(
      http.post("/api/commands/addItem", () =>
        invalidFields({ day: "Must not be in the past", title: "Taken", "title.0": "Not this one" }),
      ),
    );
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    const under = (label: RegExp) => screen.getByLabelText(label).closest('[data-part="root"]')?.textContent ?? "";
    await waitFor(() => expect(under(/^Day/)).toContain("Must not be in the past"));
    expect(under(/^Title/)).toContain("Taken");
    expect(under(/^Title/)).not.toContain("Not this one");
    expect(under(/^Title/)).not.toContain("Must not be in the past");
  });

  it("theSameProblemOnTheNextSubmitShowsAgain", async () => {
    answerQueries();
    let attempts = 0;
    server.use(
      http.post("/api/commands/addItem", () => {
        attempts++;
        return invalidFields({ title: "Taken" });
      }),
    );
    renderItems();
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.click(add);
    expect(await screen.findByText("Taken")).toBeInTheDocument();
    await userEvent.click(add);

    await waitFor(() => expect(attempts).toBe(2));
    expect(await screen.findByText("Taken")).toBeInTheDocument();
  });

  it("aSuccessClearsTheLastSubmitsServerErrors", async () => {
    answerQueries();
    let attempts = 0;
    server.use(
      http.post("/api/commands/addItem", () =>
        ++attempts === 1 ? invalidFields({ title: "Taken" }) : HttpResponse.json({ result: { id: "i1" }, events: [] }),
      ),
    );
    // No reset after the save: the draft stays, and only the success clears the message.
    const binding = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command, none }) => ({
      data: {
        counts: query("counts"),
        items: query("items", { ...paged(d), pageSize: 2 }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
        draft: local(emptyDraft),
        errors: local(noErrors),
      },
      events: { addItem: command("addItem", (item) => item), saveSupplier: none() },
    }));
    renderItems(binding);
    await screen.findByText("Apples");
    const add = screen.getByRole("button", { name: "Add item" });

    await userEvent.click(add);
    expect(await screen.findByText("Taken")).toBeInTheDocument();
    await userEvent.click(add);

    await waitFor(() => expect(attempts).toBe(2));
    await waitFor(() => expect(screen.queryByText("Taken")).not.toBeInTheDocument());
  });

  describe("a Dialog", () => {
    // The add Form in a Dialog: the page shows its button until it is clicked.
    const inADialog: SurfaceJson = {
      ...items,
      components: items.components
        .map((c) =>
          c.id === "root" ? { ...c, children: ["open", "filters", "table", "adding", "supplier", "period"] } : c,
        )
        .concat({ id: "adding", component: "Dialog", label: "New item", title: "Add an item", children: ["addForm"] }),
    };
    const addInADialog = async () => {
      renderWithProviders(<Surface surface={inADialog} binding={itemsBinding()} />);
      await userEvent.click(await screen.findByRole("button", { name: "New item" }));
      const dialog = await screen.findByRole("dialog", { name: "Add an item" });
      await userEvent.click(screen.getByRole("button", { name: "Add item" }));
      return dialog;
    };

    it("closesWhenTheCommandItsFormSentSucceeds", async () => {
      answerQueries();
      server.use(http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "i1" }, events: [] })));
      const dialog = await addInADialog();
      await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    });

    it("staysOpenShowingTheRefusal", async () => {
      answerQueries();
      server.use(http.post("/api/commands/addItem", () => invalidFields({ title: "Taken" })));
      const dialog = await addInADialog();
      expect(await screen.findByText("Taken")).toBeInTheDocument();
      expect(dialog).toHaveAttribute("data-state", "open");
    });
  });

  it("sendsAnEntryItsRuleRefusesOrDoesNotKnowAsItIsAndAProblemOutsideAFormIsAToast", async () => {
    answerQueries();
    const bodies: unknown[] = [];
    server.use(
      http.post("/api/commands/addItem", async ({ request }) => {
        bodies.push(await request.json());
        return invalidFields({ title: "Must not be blank" });
      }),
    );
    const binding = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command }) => ({
      data: {
        counts: query("counts"),
        items: query("items", { ...paged(d), pageSize: 2 }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
        draft: local(emptyDraft),
        errors: local(noErrors),
      },
      events: {
        addItem: command("addItem", (item) => item),
        // The supplier Button sends a literal title of spaces, and a colour addItem does not take.
        saveSupplier: command("addItem", (context) => context as unknown as AddItem),
      },
    }));
    renderItems(binding);
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Save supplier" }));

    await waitFor(() => expect(bodies).toEqual([{ title: "   ", colour: "red" }]));
    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(screen.queryByText("Must not be blank")).not.toBeInTheDocument();
  });

  it("aFormThatBreaksItsCommandIsRefused", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const required = {
      ...items,
      components: items.components.map((c) => (c.id === "draftTitle" ? { ...c, required: true } : c)),
    };
    expect(() => renderWithProviders(<Surface surface={required} binding={itemsBinding()} />)).toThrow(
      `TextField "draftTitle": "required" is gone`,
    );
  });

  it("anotherProblemIsAToastAndKeepsTheDraft", async () => {
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => stale()));
    renderItems();
    await screen.findByText("Apples");
    await userEvent.type(screen.getByLabelText(/^Title/), "s");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(screen.getByText("This record changed since you loaded it")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/)).toHaveValue("Milks");
  });

  it("aNetworkFailureIsAToast", async () => {
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => HttpResponse.error()));
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByText("Could not save")).toBeInTheDocument();
  });

  it("aLostSessionGoesToRouxsSessionHandling", async () => {
    const lost = vi.fn<() => void>();
    const unsubscribe = onSessionLost(lost);
    answerQueries();
    server.use(http.post("/api/commands/addItem", () => new HttpResponse(null, { status: 401 })));
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() => expect(lost).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Could not save")).not.toBeInTheDocument();

    server.use(http.get("/api/queries/items", () => new HttpResponse(null, { status: 401 })));
    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));

    await waitFor(() => expect(lost).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    unsubscribe();
  });

  it("anUnboundEventSaysSo", async () => {
    answerQueries();
    renderItems();
    await screen.findByText("Apples");

    await userEvent.click(screen.getByRole("button", { name: "Save supplier" }));

    expect(await screen.findAllByText('"saveSupplier" is not bound to a command yet')).toHaveLength(1);
  });

  describe("a table's paging", () => {
    // A table's pager and headers write its paging paths; the query must read them, or Next page does nothing.
    function tableBinding(items: (d: Ref<ItemsData>) => Record<string, unknown>, rowsFromQuery = true): Binding {
      return bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, none }) => ({
        data: {
          counts: query("counts"),
          items: rowsFromQuery ? query("items", items(d)) : local<ItemsData["items"]>(pageOf([], { pageSize: 2 })),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: { addItem: none(), saveSupplier: none() },
      }));
    }
    const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

    it("aQueryThatDoesNotReadThePageIndexIsRefused", () => {
      quiet();
      const binding = tableBinding((d) => ({ sortBy: d.itemsArgs.sortBy, sortDirection: d.itemsArgs.sortDirection }));
      expect(() => renderItems(binding)).toThrow(
        "table writes pageIndex to /itemsArgs/pageIndex, but the items query doesn't read it, so the table's pager would do nothing: pass pageIndex: d.itemsArgs.pageIndex to query(\"items\", ...) in the binding.",
      );
    });

    it("aQueryThatReadsThePageIndexFromAnotherPathIsRefused", () => {
      quiet();
      const binding = tableBinding((d) => ({ ...paged(d), pageIndex: d.draft.day }));
      expect(() => renderItems(binding)).toThrow("table writes pageIndex to /itemsArgs/pageIndex, but the items query");
    });

    it("aQueryThatDoesNotReadTheSortIsRefused", () => {
      quiet();
      const binding = tableBinding((d) => ({ ...paged(d), sortDirection: "ASC" }));
      expect(() => renderItems(binding)).toThrow(
        "table writes sortDirection to /itemsArgs/sortDirection, but the items query doesn't read it, so the table's sortable headers would do nothing",
      );
    });

    it("rowsThatAreNoQuerysAnswerAreRefused", () => {
      quiet();
      expect(() => renderItems(tableBinding(paged, false))).toThrow(
        "table's rows are not a query's answer, so its pages can't be fetched: bind them to a path and fill it with query(...) in the binding.",
      );
    });

    it("aPagingPropThatIsNotAPathIsRefused", () => {
      quiet();
      const fixed: SurfaceJson = {
        ...items,
        components: items.components.map((c) => (c.id === "table" ? { ...c, pageIndex: 0 } : c)),
      };
      expect(() => renderWithProviders(<Surface surface={fixed} binding={tableBinding(paged)} />)).toThrow(
        'table\'s pageIndex is not a path, so its pager would do nothing: bind it, e.g. "pageIndex": {"@path": "/itemsArgs/pageIndex"}, and pass that path to query("items", ...).',
      );
    });

    it("aMissingPagingPropIsRefusedBeforeTheSdkSeesIt", () => {
      quiet();
      const unpaged: SurfaceJson = {
        ...items,
        components: items.components.map((c) =>
          c.id === "table" ? Object.fromEntries(Object.entries(c).filter(([key]) => key !== "sortBy")) : c,
        ) as SurfaceJson["components"],
      };
      expect(() => renderWithProviders(<Surface surface={unpaged} binding={tableBinding(paged)} />)).toThrow(
        "table's sortBy is not a path, so its sortable headers would do nothing",
      );
    });

    it("literalRowsAreRefused", () => {
      quiet();
      const fixed: SurfaceJson = {
        ...items,
        components: items.components.map((c) => (c.id === "table" ? { ...c, rows: pageOf([], {}) } : c)),
      };
      expect(() => renderWithProviders(<Surface surface={fixed} binding={tableBinding(paged)} />)).toThrow(
        "table's rows are not a query's answer",
      );
    });

    it("aTableWithItsPagingBoundReachesItsLastPage", async () => {
      const asked = answerQueries();
      renderItems(tableBinding((d) => ({ ...paged(d), status: d.itemsArgs.status, pageSize: 2 })));
      await screen.findByText("Apples");
      await userEvent.click(screen.getByLabelText("Next page"));
      await userEvent.click(screen.getByLabelText("Next page"));
      expect(await screen.findByText("Eggs")).toBeInTheDocument();
      expect(asked.at(-1)?.get("pageIndex")).toBe("2");
    });
  });

  describe("route params", () => {
    // The items surface on a member's page: the items query's status read from the page's $memberId.
    const memberItems: SurfaceJson = {
      ...items,
      data: { memberId: { param: "memberId" }, items: { query: "items", args: { status: "/memberId" } } },
    };
    type MemberData = ItemsData & { memberId: string };
    const byParam = bind<Shaped<MemberData, ItemsEvents>>(({ d, query, local, none, param }) => ({
      data: {
        memberId: param("memberId"),
        counts: query("counts"),
        items: query("items", { ...paged(d), pageSize: 2, status: d.memberId }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
        draft: local(emptyDraft),
        errors: local(noErrors),
      },
      events: { addItem: none(), saveSupplier: none() },
    }));

    it("aQueryArgReadsTheRoutesParam", async () => {
      const asked = answerQueries();
      renderInRouter(<Surface surface={memberItems} binding={byParam} />, "/members/open");
      expect(await screen.findByText("Apples")).toBeInTheDocument();
      expect(asked.map((params) => params.get("status"))).not.toContain(null);
      expect(asked.at(-1)?.get("status")).toBe("open");
    });

    it("aNewParamRefetches", async () => {
      const asked = answerQueries();
      const { router } = renderInRouter(<Surface surface={memberItems} binding={byParam} />, "/members/open");
      await screen.findByText("Apples");
      await act(() => router.navigate({ to: "/members/$memberId", params: { memberId: "done" } }));
      await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("done"));
    });

    const withSteps = (steps: (d: Ref<MemberData>) => Step[]) =>
      bind<Shaped<MemberData, ItemsEvents>>(({ d, query, local, none, param, command }) => ({
        data: {
          memberId: param("memberId"),
          counts: query("counts"),
          items: query("items", { ...paged(d), pageSize: 2, status: d.memberId }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: { addItem: command("addItem", (item) => item, { onSuccess: steps(d) }), saveSupplier: none() },
      }));

    it("stepsThatLeaveTheParamAloneAreKept", async () => {
      answerQueries();
      renderInRouter(
        <Surface
          surface={memberItems}
          binding={withSteps((d) => [{ toast: "Added" }, { reset: d.draft }, { set: d.itemsArgs.search, value: "" }])}
        />,
        "/members/open",
      );
      expect(await screen.findByText("Apples")).toBeInTheDocument();
    });

    it("aStepThatResetsTheParamIsRefused", () => {
      expect(() =>
        renderWithProviders(<Surface surface={memberItems} binding={withSteps((d) => [{ reset: d.memberId }])} />),
      ).toThrow("addItem's onSuccess changes /memberId, the route's $memberId");
    });

    it("aStepThatChangesTheParamIsRefused", () => {
      const resetting = bind<Shaped<MemberData, ItemsEvents>>(({ d, query, local, none, param, command }) => ({
        data: {
          memberId: param("memberId"),
          counts: query("counts"),
          items: query("items", { ...paged(d), status: d.memberId }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: {
          addItem: command("addItem", (item) => item, { onSuccess: [{ set: d.memberId, value: "x" }] }),
          saveSupplier: none(),
        },
      }));
      expect(() => renderWithProviders(<Surface surface={memberItems} binding={resetting} />)).toThrow(
        "addItem's onSuccess changes /memberId, the route's $memberId, which the page can't change: drop the step, " +
          "or keep the value under a local key.",
      );
    });

    it("aParamThePageLacksSaysSoNamingTheFix", () => {
      expect(() => renderWithProviders(<Surface surface={memberItems} binding={byParam} />)).toThrow(
        "The surface reads the route's $memberId, but this page's route has none: render the surface on a route " +
          "whose path has $memberId (as /things/$memberId), or drop the param from its data.",
      );
    });

    it("aBindingArgNotReadingTheDeclaredPathIsRefused", () => {
      const other = bind<Shaped<MemberData, ItemsEvents>>(({ d, query, local, none, param }) => ({
        data: {
          memberId: param("memberId"),
          counts: query("counts"),
          items: query("items", { ...paged(d), status: d.itemsArgs.status }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: { addItem: none(), saveSupplier: none() },
      }));
      expect(() => renderWithProviders(<Surface surface={memberItems} binding={other} />)).toThrow(
        "The items query's arg \"status\" reads /itemsArgs/status, but the surface's data declares /memberId for it: " +
          'pass status: d.memberId in the binding\'s query("items", ...).',
      );
    });

    it("aDeclaredArgTheBindingLeavesOutOrWritesIsRefused", () => {
      const binding = (status?: "open") =>
        bind<Shaped<MemberData, ItemsEvents>>(({ d, query, local, none, param }) => ({
          data: {
            memberId: param("memberId"),
            counts: query("counts"),
            items: query("items", { ...paged(d), ...(status === undefined ? {} : { status }) }),
            itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
            draft: local(emptyDraft),
            errors: local(noErrors),
          },
          events: { addItem: none(), saveSupplier: none() },
        }));
      expect(() => renderWithProviders(<Surface surface={memberItems} binding={binding()} />)).toThrow(
        "The items query's arg \"status\" is not passed, but the surface's data declares /memberId for it",
      );
      expect(() => renderWithProviders(<Surface surface={memberItems} binding={binding("open")} />)).toThrow(
        "The items query's arg \"status\" is a written value, but the surface's data declares /memberId for it",
      );
    });

    it("leavesUncheckedAPathTheDataBlockNamesAsNoQuery", () => {
      answerQueries();
      const kept: SurfaceJson = { ...items, data: { items: { local: true } } };
      const binding = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, none }) => ({
        data: {
          counts: query("counts"),
          items: query("items", { ...paged(d), status: "open" }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: { addItem: none(), saveSupplier: none() },
      }));
      expect(() => renderWithProviders(<Surface surface={kept} binding={binding} />)).not.toThrow();
    });
  });

  describe("navigation", () => {
    function navigatingBinding(onSuccess: "navigate" | "stay"): Binding {
      return bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command, navigate }) => ({
        data: {
          counts: query("counts"),
          items: query("items", { ...paged(d), pageSize: 2 }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: {
          addItem: command("addItem", (item) => item, {
            onSuccess: onSuccess === "navigate" ? [{ toast: "Item added" }, { navigate: "/members" }] : [],
          }),
          saveSupplier: navigate("/ranks"),
        },
      }));
    }

    function renderRouted(binding: Binding) {
      return renderInRouter(
        <>
          <Surface surface={items} binding={binding} />
          <Toaster />
        </>,
      );
    }

    it("anEventGoesToItsPageWithoutACommand", async () => {
      answerQueries();
      renderRouted(navigatingBinding("navigate"));
      await screen.findByText("Apples");
      expect(screen.getByText("Home page")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Save supplier" }));

      expect(await screen.findByText("Ranks page")).toBeInTheDocument();
      expect(screen.queryByText(/is not bound/)).not.toBeInTheDocument();
    });

    it("aCommandsSuccessEndsOnItsPageAfterTheStepsBefore", async () => {
      answerQueries();
      server.use(http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "i1" }, events: [] })));
      renderRouted(navigatingBinding("navigate"));
      await screen.findByText("Apples");

      await userEvent.click(screen.getByRole("button", { name: "Add item" }));

      expect(await screen.findByText("Members page")).toBeInTheDocument();
      expect(screen.getByText("Item added")).toBeInTheDocument();
    });

    it("aCommandsSuccessGoesToAPageMadeFromItsResult", async () => {
      answerQueries();
      server.use(http.post("/api/commands/addItem", () => HttpResponse.json({ result: { id: "m-9" }, events: [] })));
      const toTheNew = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, command, none }) => ({
        data: {
          counts: query("counts"),
          items: query("items", { ...paged(d), pageSize: 2 }),
          itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
          draft: local(emptyDraft),
          errors: local(noErrors),
        },
        events: {
          addItem: command("addItem", (item) => item, {
            onSuccess: [{ navigate: "/members/$memberId", params: (added) => ({ memberId: added.id }) }],
          }),
          saveSupplier: none(),
        },
      }));
      const { router } = renderRouted(toTheNew);
      await screen.findByText("Apples");

      await userEvent.click(screen.getByRole("button", { name: "Add item" }));

      expect(await screen.findByText("Member page")).toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/members/m-9");
    });

    it("aRefusedCommandStaysOnThePage", async () => {
      answerQueries();
      server.use(http.post("/api/commands/addItem", () => stale()));
      renderRouted(navigatingBinding("navigate"));
      await screen.findByText("Apples");

      await userEvent.click(screen.getByRole("button", { name: "Add item" }));

      expect(await screen.findByText("Could not save")).toBeInTheDocument();
      expect(screen.getByText("Home page")).toBeInTheDocument();
    });

    it("aSuccessWithNoNavigateStaysOnThePage", async () => {
      answerQueries();
      let added = false;
      server.use(
        http.post("/api/commands/addItem", () => {
          added = true;
          return HttpResponse.json({ result: { id: "i1" }, events: [] });
        }),
      );
      renderRouted(navigatingBinding("stay"));
      await screen.findByText("Apples");

      await userEvent.click(screen.getByRole("button", { name: "Add item" }));

      await waitFor(() => expect(added).toBe(true));
      expect(screen.getByText("Home page")).toBeInTheDocument();
    });
  });

  it("aQueryWithoutAPageIndexRefetchesWhenAFilterChanges", async () => {
    const asked = answerQueries();
    const binding = bind<Shaped<ItemsData, ItemsEvents>>(({ d, query, local, none }) => ({
      data: {
        counts: query("counts"),
        items: query("items", { status: d.itemsArgs.status, pageSize: 2 }),
        itemsArgs: local({ search: "", status: "open", pageIndex: 0, sortBy: "", sortDirection: "" }),
        draft: local(emptyDraft),
        errors: local(noErrors),
      },
      events: { addItem: none(), saveSupplier: none() },
    }));
    renderWithProviders(<Surface surface={cards} binding={binding} />);
    expect(await screen.findByText("Apples")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));

    await waitFor(() => expect(asked.at(-1)?.toString()).toBe("status=done&pageSize=2"));
  });

  it("startsAgainWithANewBinding", async () => {
    const asked = answerQueries();
    const view = renderItems(itemsBinding({ draft: { title: "Milk", day: "" } }));
    await screen.findByText("Apples");

    view.rerender(
      <>
        <Surface surface={items} binding={itemsBinding({ draft: { title: "Eggs", day: "" } })} />
        <Toaster />
      </>,
    );

    await waitFor(() => expect(screen.getByLabelText(/^Title/)).toHaveValue("Eggs"));
    expect(await screen.findByText("Apples")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Done" }));
    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("done"));
  });

  it("letsGoOfTheDataModelWhenItLeaves", async () => {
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
    answerQueries();
    const view = renderItems();
    await screen.findByText("Apples");

    view.unmount();

    expect(released).toEqual(
      expect.arrayContaining(["/itemsArgs/status", "/itemsArgs/search", "/itemsArgs/pageIndex"]),
    );
  });
});
