// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { pageOf } from "../../testing";
import { rulesFor } from "../../testing/css";
import { renderInRouter } from "../../testing/router";
import { renderSurface, startSurface } from "../testSurface";
import { sortingOf } from "./data";

const jobs = [
  {
    customer: "Ann Lee",
    job: "Leaky tap",
    due: "2026-12-01",
    price: { minorUnits: 12500, currency: "USD" },
    status: "Unassigned",
  },
  {
    customer: "Bo Diaz",
    job: "New boiler",
    due: "2026-12-03",
    price: { minorUnits: 250000, currency: "USD" },
    status: "Done",
  },
];

const names = [
  { id: "7", name: "Ann Lee", at: "10:30", crew: ["Cy", "Di"] },
  { id: "8", name: "Bo Diaz", at: "14:05", crew: [] },
  { id: "9", name: "Cy Fox", at: "16:00", crew: ["Ed"] },
];

// Every table binds the paths its pager and headers write (the catalog requires them).
const pagingPaths = { pageIndex: { "@path": "/page" }, sortBy: { "@path": "/by" }, sortDirection: { "@path": "/dir" } };

const table = (extra: Record<string, unknown> = {}) => [
  {
    id: "root",
    component: "DataTable",
    ...pagingPaths,
    rows: { "@path": "/jobs" },
    columns: [
      { header: "Name", field: "name", sort: "byName" },
      { header: "Crew", field: "crew", sort: "byCrew", format: "list" },
      { header: "At", field: "at" },
    ],
    ...extra,
  },
];

describe("DataTable", () => {
  describe("row actions", () => {
    const rows = [
      { id: "7", name: "Ann Lee", open: true },
      { id: "8", name: "Bo Diaz", open: false },
    ];
    const withActions = table({
      columns: [{ header: "Name", field: "name" }],
      actions: [
        { label: "Close", event: "closeJob", context: { jobId: "id" }, when: "open" },
        { label: "Copy", event: "copyJob", context: { jobId: "id", name: "name" } },
      ],
    });

    it("shows each action on its row, and one with a when only where that field is true", () => {
      renderSurface(withActions, { jobs: pageOf(rows, {}) });
      const [, ann, bo] = screen.getAllByRole("row");
      expect(within(ann).getByRole("button", { name: "Close" })).toBeTruthy();
      expect(within(ann).getByRole("button", { name: "Copy" })).toBeTruthy();
      expect(within(bo).queryByRole("button", { name: "Close" })).toBeNull();
      expect(within(bo).getByRole("button", { name: "Copy" })).toBeTruthy();
    });

    it("puts the buttons in a last column with no heading and no sort, at the end of the row", () => {
      renderSurface(withActions, { jobs: pageOf(rows, {}) });
      const headers = screen.getAllByRole("columnheader");
      const actions = headers[headers.length - 1];
      expect(headers.map((header) => header.textContent)).toEqual(["Name", ""]);
      expect(actions).not.toHaveAttribute("aria-sort");
      expect(within(actions).queryByRole("button")).toBeNull();
      const [, ann] = screen.getAllByRole("row");
      const cell = within(ann).getByRole("button", { name: "Copy" }).closest("td") as HTMLElement;
      expect(getComputedStyle(cell).textAlign).toBe("end");
    });

    it("sends its event with the row's fields as its context", async () => {
      const sent: unknown[] = [];
      renderSurface(withActions, { jobs: pageOf(rows, {}) }, (action) => sent.push(action));
      const [, , bo] = screen.getAllByRole("row");
      await userEvent.click(within(bo).getByRole("button", { name: "Copy" }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({
        name: "copyJob",
        context: { jobId: "8", name: "Bo Diaz" },
        sourceComponentId: "root",
      });
    });

    it("has no action column without actions", () => {
      renderSurface(table(), { jobs: pageOf(rows, {}) });
      expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    });

    it("has no action column when no row on the page shows an action", () => {
      const closing = table({
        columns: [{ header: "Name", field: "name" }],
        actions: [{ label: "Close", event: "closeJob", context: { jobId: "id" }, when: "open" }],
      });
      renderSurface(closing, { jobs: pageOf([{ id: "8", name: "Bo Diaz", open: false }], {}) });
      expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Name"]);
    });

    it("keeps the action column while one row on the page shows an action", () => {
      const closing = table({
        columns: [{ header: "Name", field: "name" }],
        actions: [{ label: "Close", event: "closeJob", context: { jobId: "id" }, when: "open" }],
      });
      const rows = [
        { id: "8", name: "Bo Diaz", open: false },
        { id: "9", name: "Cy Fox", open: true },
      ];
      renderSurface(closing, { jobs: pageOf(rows, {}) });
      expect(screen.getAllByRole("columnheader")).toHaveLength(2);
      expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
    });
  });

  describe("a column's emptyText", () => {
    const rows = [
      { name: "A", at: null, tag: "", crew: [] },
      { name: "B", at: "", tag: "Done", crew: ["Cy"] },
      { name: "C", at: "10:00", tag: null, crew: undefined },
    ];
    const columns = (emptyText?: string) => {
      const extra = emptyText === undefined ? {} : { emptyText };
      return [
        { header: "Name", field: "name" },
        { header: "At", field: "at", format: "time", ...extra },
        { header: "Tag", field: "tag", format: "badge", ...extra },
        { header: "Crew", field: "crew", format: "list", ...extra },
      ];
    };
    const render = (emptyText?: string) =>
      renderSurface(
        [
          {
            id: "root",
            component: "DataTable",
            ...pagingPaths,
            rows: { "@path": "/rows" },
            columns: columns(emptyText),
          },
        ],
        {
          rows: pageOf(rows, {}),
        },
      );

    it("shows the text muted for a missing value, in any format", () => {
      render("None");
      // A: time null, badge "", list [] ; B: time ""; C: badge null, list missing.
      const nones = screen.getAllByText("None");
      expect(nones).toHaveLength(6);
      for (const none of nones) expect(getComputedStyle(none).color).toBe("rgb(82, 82, 91)");
      expect(screen.getByText(/^10:00/)).toBeTruthy();
      expect(screen.getByText("Done").dataset.palette).toBe("gray");
      expect(screen.getByText("Cy")).toBeTruthy();
      expect(screen.getAllByText("None").every((none) => none.dataset.palette === undefined)).toBe(true);
    });

    it("shows no badge for an empty badge cell", () => {
      render("None");
      expect(document.querySelectorAll("[data-palette]")).toHaveLength(1);
    });

    it("leaves cells as they are without emptyText", () => {
      render();
      expect(screen.queryByText("None")).toBeNull();
      expect(document.querySelectorAll("[data-palette]")).toHaveLength(3);
    });
  });

  it("colors badges by tone", () => {
    renderSurface(
      [
        {
          id: "root",
          component: "DataTable",
          ...pagingPaths,
          rows: { "@path": "/jobs" },
          columns: [
            { header: "Customer", field: "customer" },
            { header: "Status", field: "status", format: "badge", tones: { Unassigned: "warning", Done: "success" } },
            { header: "Price", field: "price", format: "money" },
            { header: "Due", field: "due", format: "date" },
          ],
        },
      ],
      { jobs: pageOf(jobs, {}) },
    );
    expect(screen.getByText("Unassigned").dataset.palette).toBe("orange");
    expect(screen.getByText("Done").dataset.palette).toBe("green");
    expect(screen.getByText("$125.00")).toBeTruthy();
    expect(screen.getByText("Dec 1, 2026")).toBeTruthy();
  });

  it("shows a neutral badge for a value with no tone and for no value", () => {
    renderSurface(
      [
        {
          id: "root",
          component: "DataTable",
          ...pagingPaths,
          rows: { "@path": "/jobs" },
          columns: [{ header: "Status", field: "status", format: "badge" }],
        },
      ],
      { jobs: pageOf([{ status: "Open" }, {}], {}) },
    );
    expect(screen.getByText("Open").dataset.palette).toBe("gray");
  });

  it("shows a delivery column in roux's words, a state roux does not know as it is, and nothing before one", () => {
    renderSurface(
      [
        {
          id: "root",
          component: "DataTable",
          ...pagingPaths,
          rows: { "@path": "/jobs" },
          columns: [
            { header: "Customer", field: "customer" },
            { header: "Delivery", field: "delivery", format: "delivery" },
          ],
        },
      ],
      {
        jobs: pageOf(
          [
            { customer: "Ann", delivery: "not_delivered" },
            { customer: "Bo", delivery: "bounced" },
            { customer: "Cy", delivery: null },
          ],
          {},
        ),
      },
    );
    expect(screen.getByText("Not delivered").dataset.palette).toBe("red");
    expect(screen.getByText("bounced").dataset.palette).toBe("gray");
    const cy = screen.getByText("Cy").closest("tr");
    expect(cy?.querySelectorAll("td")[1]?.textContent).toBe("");
  });

  it("shows the page's rows and its pagination", () => {
    renderSurface(table(), { jobs: pageOf(names, { pageIndex: 1, pageSize: 2 }) });
    expect(screen.getByText("Cy Fox")).toBeTruthy();
    expect(screen.queryByText("Ann Lee")).toBeNull();
    expect(screen.getByText("Showing 3 to 3 of 3 rows")).toBeTruthy();
    expect(screen.getByText("of 2")).toBeTruthy();
  });

  it("shows the empty text when the page has no rows or the data is not there yet", () => {
    renderSurface(table({ emptyText: "No jobs yet" }), { jobs: pageOf([], {}) });
    expect(screen.getByText("No jobs yet")).toBeTruthy();
  });

  it("says Nothing yet when the page has no rows and there is no emptyText", () => {
    renderSurface(table(), { jobs: pageOf([], {}) });
    expect(screen.getByText("Nothing yet")).toBeTruthy();
  });

  it("shows the empty text until the page is there", () => {
    renderSurface(table(), {});
    expect(screen.getByText("Nothing yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the empty text for anything that is not a page", () => {
    renderSurface(table({ emptyText: "Loading jobs" }), { jobs: "loading" });
    expect(screen.getByText("Loading jobs")).toBeTruthy();
  });

  it("leaves the page size to the server", () => {
    renderSurface(table(), { jobs: pageOf(names, { pageIndex: 0, pageSize: 2 }) });
    expect(screen.queryByLabelText("Rows per page")).toBeNull();
  });

  it("paging writes pageIndex", async () => {
    const surface = renderSurface(table({ pageIndex: { "@path": "/page" } }), {
      jobs: pageOf(names, { pageIndex: 0, pageSize: 2 }),
      page: 0,
    });
    await userEvent.click(screen.getByLabelText("Next page"));
    expect(surface.read("/page")).toBe(1);
  });

  it("a sortable header writes sortBy and flips sortDirection", async () => {
    const surface = renderSurface(table({ sortBy: { "@path": "/by" }, sortDirection: { "@path": "/dir" } }), {
      jobs: pageOf(names, {}),
      by: "",
      dir: "ASC",
    });
    const sort = screen.getByRole("button", { name: "Name" });
    await userEvent.click(sort);
    expect(surface.read("/by")).toBe("byName");
    expect(surface.read("/dir")).toBe("ASC");
    await userEvent.click(sort);
    expect(surface.read("/dir")).toBe("DESC");
    await userEvent.click(sort);
    expect(surface.read("/by")).toBe("byName");
    expect(surface.read("/dir")).toBe("ASC");
  });

  it("sorting goes back to the first page", async () => {
    const surface = renderSurface(
      table({ pageIndex: { "@path": "/page" }, sortBy: { "@path": "/by" }, sortDirection: { "@path": "/dir" } }),
      { jobs: pageOf(names, { pageIndex: 1, pageSize: 2 }), page: 1, by: "", dir: "ASC" },
    );
    await userEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(surface.read("/page")).toBe(0);
  });

  it("marks the sorted column and leaves a column with no sort unsortable", () => {
    renderSurface(table({ sortBy: "byName", sortDirection: "DESC" }), { jobs: pageOf(names, {}) });
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBe("descending");
    expect(screen.getByRole("columnheader", { name: "Crew" }).getAttribute("aria-sort")).toBe("none");
    expect(screen.queryByRole("button", { name: "At" })).toBeNull();
  });

  it("sorts ascending when sortDirection is not given", () => {
    renderSurface(table({ sortBy: "byName" }), { jobs: pageOf(names, {}) });
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBe("ascending");
  });

  it("a link column links to the route with the row's params", async () => {
    const { element } = startSurface(
      table({
        columns: [{ header: "Name", field: "name", link: { to: "/members/$id", params: { id: "id" } } }],
      }),
      { jobs: pageOf(names, {}) },
    );
    renderInRouter(element);
    const link = await screen.findByRole("link", { name: "Ann Lee" });
    expect(link.getAttribute("href")).toBe("/members/7");
    expect(screen.getByRole("link", { name: "Cy Fox" }).getAttribute("href")).toBe("/members/9");
  });

  it("opens a row where its first link column goes, from a click anywhere on it", async () => {
    const { element } = startSurface(
      table({
        columns: [
          { header: "At", field: "at" },
          { header: "Name", field: "name", link: { to: "/members/$memberId", params: { memberId: "id" } } },
          { header: "Crew", field: "crew", format: "list", link: { to: "/ranks", params: {} } },
        ],
      }),
      { jobs: pageOf(names, {}) },
    );
    const { router } = renderInRouter(element);
    const at = await screen.findByText("10:30");

    await userEvent.click(at.closest("td") as HTMLElement);

    await waitFor(() => expect(router.state.location.pathname).toBe("/members/7"));
  });

  it("leaves a row alone when no column links", () => {
    renderSurface(table({ columns: [{ header: "Name", field: "name" }] }), { jobs: pageOf(names, {}) });
    const [, first] = screen.getAllByRole("row");
    expect(getComputedStyle(first).cursor).not.toBe("pointer");
  });

  it("list joins with commas", () => {
    renderSurface(table({ columns: [{ header: "Crew", field: "crew", format: "list" }] }), { jobs: pageOf(names, {}) });
    expect(screen.getByText("Cy, Di")).toBeTruthy();
    expect(screen.getByText("Ed")).toBeTruthy();
  });

  it("time shows hh:mm", () => {
    renderSurface(table({ columns: [{ header: "At", field: "at", format: "time" }] }), { jobs: pageOf(names, {}) });
    expect(screen.getByText("10:30 AM")).toBeTruthy();
    expect(screen.getByText("2:05 PM")).toBeTruthy();
  });

  it("number shows a count", () => {
    renderSurface(table({ columns: [{ header: "Id", field: "id", format: "number" }] }), { jobs: pageOf(names, {}) });
    expect(screen.getByText("7")).toBeTruthy();
  });

  it("lines money and number columns up at the end, and every other column at the start", () => {
    renderSurface(
      table({
        columns: [
          { header: "Name", field: "name" },
          { header: "Id", field: "id", format: "number" },
          { header: "Owed", field: "owed", format: "money" },
        ],
      }),
      { jobs: pageOf([{ name: "Ann", id: 7, owed: { minorUnits: 1250, currency: "USD" } }], {}) },
    );
    const align = (element: HTMLElement) => getComputedStyle(element).textAlign;
    expect(screen.getAllByRole("columnheader").map(align)).toEqual(["start", "end", "end"]);
    expect(screen.getAllByRole("cell").map(align)).toEqual(["start", "end", "end"]);
  });

  it("shows other values as text", () => {
    renderSurface(table({ columns: [{ header: "Id", field: "id" }] }), { jobs: pageOf(names, {}) });
    expect(screen.getByText("7")).toBeTruthy();
  });
});

describe("sortingOf", () => {
  it("sorts by the column, in the direction", () => {
    expect(sortingOf("byName", "DESC")).toEqual([{ id: "byName", desc: true }]);
    expect(sortingOf("byName", "ASC")).toEqual([{ id: "byName", desc: false }]);
    expect(sortingOf("byName", undefined)).toEqual([{ id: "byName", desc: false }]);
  });

  it("does not sort without a column", () => {
    expect(sortingOf(undefined, "DESC")).toEqual([]);
    expect(sortingOf("", "DESC")).toEqual([]);
  });
});

describe("CardList", () => {
  it("renders one card per row", () => {
    const { view } = renderSurface(
      [
        {
          id: "root",
          component: "CardList",
          rows: { "@path": "/jobs" },
          title: "customer",
          lines: [{ field: "job" }, { field: "price", format: "money" }],
          badge: { field: "status", tones: { Unassigned: "warning" } },
        },
      ],
      { jobs: pageOf(jobs, {}) },
    );
    const cards = view.container.querySelectorAll('[data-component-id="root"] .chakra-card__root');
    expect(cards).toHaveLength(2);
    const first = within(cards[0] as HTMLElement);
    expect(first.getByText("Ann Lee")).toBeTruthy();
    expect(first.getByText("Leaky tap")).toBeTruthy();
    expect(first.getByText("$125.00")).toBeTruthy();
    expect(first.getByText("Unassigned").dataset.palette).toBe("orange");
  });

  describe("keeps a card with its row", () => {
    const cardList = [{ id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "name", lines: [] }];
    const cardsOf = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('[data-component-id="root"] .chakra-card__root'));

    it("by its id: the same card is kept when its text changes or it moves", () => {
      const { view, write } = renderSurface(cardList, { jobs: pageOf(names, {}) });
      const [ann, bo] = cardsOf(view.container);
      write("/jobs", pageOf([{ ...names[1], name: "Bo D." }, names[0]], {}));
      const [boNow, annNow] = cardsOf(view.container);
      expect(boNow).toBe(bo);
      expect(annNow).toBe(ann);
      expect(boNow.textContent).toBe("Bo D.");
    });

    it("by its content when it has no id: the same card follows its row", () => {
      const rows = [{ name: "Ann Lee" }, { name: "Bo Diaz" }];
      const { view, write } = renderSurface(cardList, { jobs: pageOf(rows, {}) });
      const [ann, bo] = cardsOf(view.container);
      write("/jobs", pageOf([rows[1], rows[0]], {}));
      const [boNow, annNow] = cardsOf(view.container);
      expect(boNow).toBe(bo);
      expect(annNow).toBe(ann);
    });
  });

  it("writes each line as its format says: a time of day, a moment where the organization is", () => {
    renderSurface(
      [
        {
          id: "root",
          component: "CardList",
          rows: { "@path": "/jobs" },
          title: "name",
          lines: [
            { field: "at", format: "time" },
            { field: "arrived", format: "moment" },
          ],
        },
      ],
      { jobs: pageOf([{ name: "Ann Lee", at: "10:30", arrived: "2026-12-01T14:30:00Z" }], {}) },
    );
    expect(screen.getByText("10:30 AM")).toBeTruthy();
    expect(screen.getByText("Dec 1, 2026, 9:30 AM")).toBeTruthy();
  });

  it("makes each card a link to its record's page when it has a link", async () => {
    const { element } = startSurface(
      [
        {
          id: "root",
          component: "CardList",
          rows: { "@path": "/jobs" },
          title: "name",
          lines: [{ field: "at", format: "time" }],
          link: { to: "/members/$memberId", params: { memberId: "id" } },
        },
      ],
      { jobs: pageOf(names, {}) },
    );
    const { router } = renderInRouter(element);
    const ann = await screen.findByRole("link", { name: /Ann Lee/ });
    expect(ann.getAttribute("href")).toBe("/members/7");
    expect(within(ann).getByText("10:30 AM")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Cy Fox/ }).getAttribute("href")).toBe("/members/9");

    await userEvent.click(within(ann).getByText("10:30 AM"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/members/7"));
  });

  it("shades a linked card under the pointer", async () => {
    const { element } = startSurface(
      [
        {
          id: "root",
          component: "CardList",
          rows: { "@path": "/jobs" },
          title: "name",
          lines: [],
          link: { to: "/members/$memberId", params: { memberId: "id" } },
        },
      ],
      { jobs: pageOf(names, {}) },
    );
    renderInRouter(element);

    const ann = await screen.findByRole("link", { name: /Ann Lee/ });

    expect(rulesFor(ann)).toMatch(/:hover[^{]*\{[^}]*background:var\(--chakra-colors-bg-muted\)/);
  });

  it("makes no card a link without one", () => {
    renderSurface([{ id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "name", lines: [] }], {
      jobs: pageOf(names, {}),
    });
    expect(screen.getByText("Ann Lee")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows the empty text with no rows", () => {
    renderSurface(
      [
        {
          id: "root",
          component: "CardList",
          rows: { "@path": "/jobs" },
          title: "customer",
          lines: [],
          emptyText: "No jobs yet",
        },
      ],
      { jobs: pageOf([], {}) },
    );
    expect(screen.getByText("No jobs yet")).toBeTruthy();
  });

  it("shows a page that comes after it renders, as a query's answer does", async () => {
    const surface = renderSurface(
      [{ id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "customer", lines: [] }],
      {},
    );
    expect(screen.getByText("Nothing yet")).toBeTruthy();
    surface.write("/jobs", pageOf(jobs, {}));
    expect(await screen.findByText("Ann Lee")).toBeTruthy();
  });

  it("shows no cards for a bare array, which is not a page", () => {
    renderSurface([{ id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "customer", lines: [] }], {
      jobs,
    });
    expect(screen.getByText("Nothing yet")).toBeTruthy();
  });

  it("shows the default empty text when the rows are not there", () => {
    renderSurface([{ id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "customer", lines: [] }], {
      jobs: "loading",
    });
    expect(screen.getByText("Nothing yet")).toBeTruthy();
  });
});

describe("DataList", () => {
  const customer = {
    name: "Dana Diaz",
    phone: null,
    email: "",
    owed: { minorUnits: 18900, currency: "USD" },
    status: "Late",
  };
  const list = (items: Record<string, unknown>[]) => [
    { id: "root", component: "DataList", record: { "@path": "/customer" }, items },
  ];
  // A label's value is the element beside it.
  const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;

  it("shows each item's label beside its value", () => {
    renderSurface(list([{ label: "Name", field: "name" }]), { customer });
    expect(within(valueOf("Name")).getByText("Dana Diaz")).toBeInTheDocument();
  });

  it("shows a yes or no as Yes or No", () => {
    renderSurface(
      list([
        { label: "Texts", field: "texts" },
        { label: "Paid", field: "paid" },
      ]),
      { customer: { ...customer, texts: true, paid: false } },
    );
    expect(within(valueOf("Texts")).getByText("Yes")).toBeInTheDocument();
    expect(within(valueOf("Paid")).getByText("No")).toBeInTheDocument();
  });

  it("shows a dash for a missing value, or the item's emptyText", () => {
    renderSurface(
      list([
        { label: "Phone", field: "phone" },
        { label: "Email", field: "email", emptyText: "No email" },
      ]),
      { customer },
    );
    expect(within(valueOf("Phone")).getByText("—")).toBeInTheDocument();
    expect(within(valueOf("Email")).getByText("No email")).toBeInTheDocument();
  });

  it("lines every value up in one column, however long a label is", () => {
    renderSurface(
      list([
        { label: "Name", field: "name" },
        { label: "Viewed by the customer", field: "status" },
      ]),
      { customer },
    );
    const root = screen.getByText("Name").closest("[data-component-id]") as HTMLElement;
    expect(getComputedStyle(root).display).toBe("grid");
    expect(getComputedStyle(root).gridTemplateColumns).toBe("max-content 1fr");
    expect(getComputedStyle(screen.getByText("Name").parentElement as HTMLElement).display).toBe("contents");
  });

  it("sets a list of only amounts flush right in even-width digits, so they line up like a receipt's", () => {
    renderSurface(
      list([
        { label: "Owed", field: "owed", format: "money" },
        { label: "Visits", field: "visits", format: "number" },
      ]),
      { customer: { ...customer, visits: 12 } },
    );
    for (const amount of [valueOf("Owed"), valueOf("Visits")]) {
      expect(getComputedStyle(amount).justifySelf).toBe("end");
      expect(getComputedStyle(amount).fontVariantNumeric).toBe("tabular-nums");
    }
  });

  it("keeps an amount beside its label in a list of other values too, in even-width digits", () => {
    renderSurface(
      list([
        { label: "Name", field: "name" },
        { label: "Owed", field: "owed", format: "money" },
        { label: "Visits", field: "visits", format: "number" },
      ]),
      { customer: { ...customer, visits: 12 } },
    );
    for (const label of ["Name", "Owed", "Visits"]) {
      expect(getComputedStyle(valueOf(label)).justifySelf).not.toBe("end");
    }
    expect(getComputedStyle(valueOf("Owed")).fontVariantNumeric).toBe("tabular-nums");
    expect(getComputedStyle(valueOf("Name")).fontVariantNumeric).not.toBe("tabular-nums");
  });

  it("leaves out an item marked hideWhenEmpty while its value is missing, and shows it once there is one", () => {
    renderSurface(
      list([
        { label: "Name", field: "name", hideWhenEmpty: true },
        { label: "Phone", field: "phone", hideWhenEmpty: true },
        { label: "Email", field: "email", emptyText: "No email", hideWhenEmpty: true },
      ]),
      { customer },
    );
    expect(within(valueOf("Name")).getByText("Dana Diaz")).toBeInTheDocument();
    expect(screen.queryByText("Phone")).not.toBeInTheDocument();
    expect(screen.queryByText("Email")).not.toBeInTheDocument();
    expect(screen.queryByText("No email")).not.toBeInTheDocument();
  });

  it("formats a value as a DataTable column does", () => {
    renderSurface(
      list([
        { label: "Owed", field: "owed", format: "money" },
        { label: "Status", field: "status", format: "badge", tones: { Late: "error" } },
      ]),
      { customer },
    );
    expect(within(valueOf("Owed")).getByText("$189.00")).toBeInTheDocument();
    expect(within(valueOf("Status")).getByText("Late")).toHaveAttribute("data-palette", "red");
  });

  it("opens an item's detail from a button after its value, headed by the value, a line per reason", async () => {
    renderSurface(
      list([
        { label: "Delivery", field: "delivery", format: "delivery", detail: "why" },
        { label: "Name", field: "name", detail: "note" },
      ]),
      {
        customer: {
          ...customer,
          delivery: "not_delivered",
          why: "Email to dana@example.com bounced\nText to +16145550142 failed",
          note: null,
        },
      },
    );
    expect(screen.queryByText(/bounced/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "About Name" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "About Delivery" }));
    const popover = await screen.findByRole("dialog");
    expect(popover).toHaveAttribute("data-placement", "bottom-start");
    expect(within(popover).getByRole("heading", { name: "Not delivered" })).toBeInTheDocument();
    expect(within(popover).getByText(/Email to dana@example.com bounced\s+Text to \+16145550142 failed/)).toHaveStyle({
      whiteSpace: "pre-line",
    });
  });

  it("marks a detail behind a warning or error value as an alert, and behind any other value as information", () => {
    renderSurface(
      list([
        { label: "Delivery", field: "delivery", format: "delivery", detail: "why" },
        { label: "Status", field: "status", format: "badge", tones: { Late: "error" }, detail: "why" },
        { label: "Stage", field: "status", format: "badge", tones: { Late: "warning" }, detail: "why" },
        { label: "Plain", field: "status", tones: { Late: "error" }, detail: "why" },
        { label: "Untoned", field: "status", format: "badge", detail: "why" },
        { label: "Owed", field: "owed", format: "money", detail: "why" },
      ]),
      { customer: { ...customer, delivery: "delivered", why: "Text to +16145550142 failed" } },
    );
    const iconOf = (label: string) => screen.getByRole("button", { name: `About ${label}` });
    const colorOf = (label: string) => /color:var\(--chakra-colors-([a-z.-]+)\)/.exec(rulesFor(iconOf(label)))?.[1];
    expect(iconOf("Delivery")).toHaveAttribute("data-alert", "false");
    expect(iconOf("Status")).toHaveAttribute("data-alert", "true");
    expect(colorOf("Status")).toBe("red-fg");
    expect(iconOf("Stage")).toHaveAttribute("data-alert", "true");
    expect(colorOf("Stage")).toBe("orange-fg");
    expect(iconOf("Plain")).toHaveAttribute("data-alert", "false");
    expect(iconOf("Untoned")).toHaveAttribute("data-alert", "false");
    expect(iconOf("Owed")).toHaveAttribute("data-alert", "false");
    expect(colorOf("Owed")).toBe("fg-muted");
  });

  it("shows no detail button for an item without a detail, whatever its record holds", () => {
    renderSurface(list([{ label: "Name", field: "name" }]), {
      customer: { ...customer, undefined: "a field named undefined" },
    });
    expect(screen.queryByRole("button", { name: "About Name" })).not.toBeInTheDocument();
  });

  it("shows a delivery state in roux's words and tones", () => {
    const states = {
      delivered: ["Delivered", "green"],
      sent: ["Sent", "gray"],
      sending: ["Sending", "gray"],
      not_delivered: ["Not delivered", "red"],
    };
    for (const [state, [words, palette]] of Object.entries(states)) {
      const { view } = renderSurface(list([{ label: "Delivery", field: "delivery", format: "delivery" }]), {
        customer: { ...customer, delivery: state },
      });
      expect(within(valueOf("Delivery")).getByText(words)).toHaveAttribute("data-palette", palette);
      view.unmount();
    }
  });

  it("shows a delivery state roux does not know as it is, neutral", () => {
    renderSurface(list([{ label: "Delivery", field: "delivery", format: "delivery" }]), {
      customer: { ...customer, delivery: "bounced" },
    });
    expect(within(valueOf("Delivery")).getByText("bounced")).toHaveAttribute("data-palette", "gray");
  });

  it("shows a delivery not yet started as empty", () => {
    renderSurface(list([{ label: "Delivery", field: "delivery", format: "delivery", hideWhenEmpty: true }]), {
      customer: { ...customer, delivery: null },
    });
    expect(screen.queryByText("Delivery")).not.toBeInTheDocument();
  });

  it("shows dashes before its record is there", () => {
    renderSurface(list([{ label: "Name", field: "name" }]));
    expect(within(valueOf("Name")).getByText("—")).toBeInTheDocument();
  });
});

describe("a list's emptyText", () => {
  const searched = { "@call": "required", args: { value: { "@path": "/args/search" } } };
  const rules = [
    { if: searched, then: { "@call": "formatString", args: { value: 'No jobs match "${/args/search}"' } } },
    { then: "No jobs yet" },
  ];

  it("aPlainEmptyTextShowsAsBefore", () => {
    renderSurface(table({ emptyText: "No jobs yet" }), { jobs: pageOf([], {}) });
    expect(screen.getByText("No jobs yet")).toBeTruthy();
  });

  it("theEmptyTextFollowsTheSearch", () => {
    const { write } = renderSurface(table({ emptyText: rules }), { jobs: pageOf([], {}), args: { search: "bob" } });
    expect(screen.getByText('No jobs match "bob"')).toBeTruthy();
    write("/args/search", "");
    expect(screen.getByText("No jobs yet")).toBeTruthy();
    expect(screen.queryByText(/No jobs match/)).toBeNull();
  });

  it("rowsHideTheEmptyText", () => {
    renderSurface(table({ emptyText: rules }), { jobs: pageOf(names, {}), args: { search: "" } });
    expect(screen.getByText("Ann Lee")).toBeTruthy();
    expect(screen.queryByText("No jobs yet")).toBeNull();
  });

  it("shows the winning rule before the rows arrive", () => {
    renderSurface(table({ emptyText: rules }), { args: { search: "" } });
    expect(screen.getByText("No jobs yet")).toBeTruthy();
  });

  it("a CardList shows the winning rule", () => {
    const cards = [
      { id: "root", component: "CardList", rows: { "@path": "/jobs" }, title: "name", lines: [], emptyText: rules },
    ];
    renderSurface(cards, { jobs: pageOf([], {}), args: { search: "bob" } });
    expect(screen.getByText('No jobs match "bob"')).toBeTruthy();
  });
});
