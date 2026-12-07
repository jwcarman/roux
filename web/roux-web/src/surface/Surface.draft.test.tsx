// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceJson } from "../a2ui";
import { Toaster, toaster } from "../feedback/toaster";
import type { Money } from "../money/money";
import { stale } from "../testing/problems";
import { renderWithProviders } from "../testing/render";
import { server } from "../testing/server";
import { surfaces, type Binding } from "./bind";
import { Surface } from "./Surface";
import { contract, type Commands, type Item, type Queries, type Shaped } from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });

const fields = [
  { id: "title", component: "TextField", label: "Title", value: at("/itemDraft/title") },
  { id: "notes", component: "TextField", label: "Notes", value: at("/itemDraft/notes") },
  { id: "price", component: "MoneyInput", label: "Price", value: at("/itemDraft/price") },
  { id: "done", component: "Checkbox", label: "Done", value: at("/itemDraft/done") },
  {
    id: "save",
    component: "Button",
    label: "Save",
    action: {
      event: {
        name: "editItem",
        context: {
          title: at("/itemDraft/title"),
          notes: at("/itemDraft/notes"),
          price: at("/itemDraft/price"),
          done: at("/itemDraft/done"),
          version: at("/itemDraft/version"),
        },
      },
    },
  },
];
const form = { id: "editForm", component: "Form", child: "editFields", submit: "save", actions: ["save"] };
const editFields = { id: "editFields", component: "Column", children: ["title", "notes", "price", "done"] };

/** An item's page: its title, and an Edit dialog whose Form edits a draft of it. */
const inADialog: SurfaceJson = {
  id: "item",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["heading", "editing"] },
    { id: "heading", component: "Text", text: at("/item/title") },
    { id: "editing", component: "Dialog", label: "Edit", title: "Edit the item", adds: false, children: ["editForm"] },
    form,
    editFields,
    ...fields,
  ],
};

/** The same Form on the page itself, not in a Dialog. */
const onThePage: SurfaceJson = {
  id: "item",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["heading", "editForm"] },
    { id: "heading", component: "Text", text: at("/item/title") },
    form,
    editFields,
    ...fields,
  ],
};

// What surfaceTypes would generate for the surfaces above.
interface ItemData {
  item: { title: string };
  itemDraft: { title: string; notes: string; price: Money; done: boolean; version: number };
}
interface ItemEvents {
  editItem: { title: string; notes: string; price: Money; done: boolean; version: number };
}

const bind: ReturnType<typeof surfaces<Queries, Commands>>["bind"] = (spec) =>
  surfaces<Queries, Commands>(contract).bind(spec);

function itemBinding(onSuccess: "reset" | "none" = "none"): Binding {
  return bind<Shaped<ItemData, ItemEvents>>(({ d, query, draft, command }) => ({
    data: {
      item: query("item", { id: "i1" }),
      itemDraft: draft(query("item", { id: "i1" })),
    },
    events: {
      editItem: command("editItem", (edit) => ({ ...edit, id: "i1" }), {
        onSuccess: onSuccess === "reset" ? [{ reset: d.itemDraft }] : [],
      }),
    },
  }));
}

describe("a draft's args", () => {
  it("are its record's query's, as the data block declares them", () => {
    const declared: SurfaceJson = {
      ...onThePage,
      data: {
        itemId: { param: "itemId" },
        item: { query: "item", args: { id: "/itemId" } },
        itemDraft: { draft: "item" },
      },
    };
    const binding = bind<Shaped<ItemData & { itemId: string }, ItemEvents>>(({ d, query, draft, param, none }) => ({
      data: {
        itemId: param("itemId"),
        item: query("item", { id: d.itemId }),
        itemDraft: draft(query("item", { id: "i1" })),
      },
      events: { editItem: none() },
    }));
    expect(() => renderWithProviders(<Surface surface={declared} binding={binding} />)).toThrow(
      "The item query's arg \"id\" is a written value, but the surface's data declares /itemId for it: pass " +
        'id: d.itemId in the binding\'s query("item", ...).',
    );
  });
});

const milk: Item = {
  id: "i1",
  title: "Milk",
  notes: null,
  price: { minorUnits: 250, currency: "USD" },
  done: true,
  version: 3,
};

/** Answers the item lookup with what `current` holds when it is asked. */
function answerItem(current: { item: Item }) {
  server.use(http.get("/api/queries/item", () => HttpResponse.json(current.item)));
}

/** Records each editItem body; the item afterwards is `then` (the server's copy after the edit). */
function answerEdit(current: { item: Item }, then: Partial<Item>) {
  const sent: unknown[] = [];
  server.use(
    http.post("/api/commands/editItem", async ({ request }) => {
      sent.push(await request.json());
      current.item = { ...current.item, ...then, version: current.item.version + 1 };
      return HttpResponse.json({ result: null, events: [] });
    }),
  );
  return sent;
}

const field = (name: string) => screen.getByLabelText(name, { exact: false });

async function openEdit(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  return screen.findByRole("dialog", { name: "Edit the item" });
}

describe("a draft of a record", () => {
  beforeEach(() => {
    document.cookie = "XSRF-TOKEN=t";
  });
  afterEach(() => act(() => toaster.remove()));

  it("opensItsDialogWithTheRecordsValuesAsItsFieldsHoldThem", async () => {
    answerItem({ item: milk });
    renderWithProviders(<Surface surface={inADialog} binding={itemBinding()} />);
    await openEdit();
    expect(field("Title")).toHaveValue("Milk");
    expect(field("Notes")).toHaveValue("");
    expect(field("Price")).toHaveValue("2.50");
    expect(field("Done")).toBeChecked();
  });

  it("asksForARecordOnceWhenAPathShowsItAndADraftEditsIt", async () => {
    const asked: string[] = [];
    answerItem({ item: milk });
    server.events.on("request:start", ({ request }) => {
      if (request.url.includes("/queries/item")) asked.push(request.url);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    renderWithProviders(<Surface surface={inADialog} binding={itemBinding()} />);
    await openEdit();
    expect(asked).toHaveLength(1);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("Duplicate Queries");
    warn.mockRestore();
    server.events.removeAllListeners();
  });

  it("dropsACancelledEditAndOpensAgainWithTheRecord", async () => {
    answerItem({ item: milk });
    renderWithProviders(<Surface surface={inADialog} binding={itemBinding()} />);
    const dialog = await openEdit();
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Oat milk");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    await openEdit();
    expect(field("Title")).toHaveValue("Milk");
  });

  it("keepsWhatIsTypedWhileTheDialogCloses", async () => {
    answerItem({ item: milk });
    renderWithProviders(<Surface surface={inADialog} binding={itemBinding()} />);
    const dialog = await openEdit();
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Oat milk");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(field("Title")).toHaveValue("Oat milk");
  });

  it("sendsTheEditWithTheVersionItWasMadeFromAndOpensNextWithTheRecordAsItIsNow", async () => {
    const current = { item: milk };
    answerItem(current);
    const sent = answerEdit(current, { title: "Oat milk", notes: "Two cartons" });
    renderWithProviders(<Surface surface={inADialog} binding={itemBinding()} />);
    const dialog = await openEdit();
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Oat milk");
    await userEvent.type(field("Notes"), "Two cartons");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      {
        id: "i1",
        title: "Oat milk",
        notes: "Two cartons",
        price: { minorUnits: 250, currency: "USD" },
        done: true,
        version: 3,
      },
    ]);
    expect(await screen.findByText("Oat milk")).toBeInTheDocument();
    await openEdit();
    expect(field("Notes")).toHaveValue("Two cartons");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ version: 4 });
  });

  it("keepsTheDialogOpenAndSaysSoWhenTheRecordChangedSinceItOpened", async () => {
    answerItem({ item: milk });
    server.use(http.post("/api/commands/editItem", () => stale()));
    renderWithProviders(
      <>
        <Surface surface={inADialog} binding={itemBinding()} />
        <Toaster />
      </>,
    );
    const dialog = await openEdit();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("This record changed since you loaded it")).toBeInTheDocument();
    expect(dialog).toHaveAttribute("data-state", "open");
  });

  it("fillsAFormOnThePageWhenTheRecordFirstComesAndAgainOnReset", async () => {
    const current = { item: milk };
    answerItem(current);
    const sent = answerEdit(current, { title: "Milk (2%)" });
    renderWithProviders(<Surface surface={onThePage} binding={itemBinding("reset")} />);
    expect(await screen.findByLabelText("Title", { exact: false })).toHaveValue("Milk");
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Skim");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(field("Title")).toHaveValue("Milk (2%)"));
  });

  it("fillsTheFormAgainOnResetWhenTheRecordIsUnchanged", async () => {
    answerItem({ item: milk });
    const sent: unknown[] = [];
    server.use(
      http.post("/api/commands/editItem", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ result: null, events: [] });
      }),
    );
    renderWithProviders(<Surface surface={onThePage} binding={itemBinding("reset")} />);
    expect(await screen.findByLabelText("Title", { exact: false })).toHaveValue("Milk");
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Skim");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(field("Title")).toHaveValue("Milk"));
  });

  it("keepsWhatIsTypedWhenTheRecordIsFetchedAgain", async () => {
    const current = { item: milk };
    answerItem(current);
    const sent = answerEdit(current, { title: "Milk (2%)" });
    renderWithProviders(<Surface surface={onThePage} binding={itemBinding()} />);
    expect(await screen.findByLabelText("Title", { exact: false })).toHaveValue("Milk");
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Skim");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(await screen.findByText("Milk (2%)")).toBeInTheDocument();
    expect(field("Title")).toHaveValue("Skim");
  });

  it("refusesASubmitThatReadsWhatALocalDraftNeverHolds", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const binding = bind<Shaped<ItemData, ItemEvents>>(({ query, local, command }) => ({
      data: {
        item: query("item", { id: "i1" }),
        itemDraft: local({ title: "", notes: "", price: { minorUnits: 0, currency: "USD" }, done: false, version: 0 }),
      },
      events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1" })) },
    }));
    const noVersion = bind<Shaped<ItemData, ItemEvents>>(({ query, local, command }) => ({
      data: {
        item: query("item", { id: "i1" }),
        itemDraft: local({
          title: "",
          notes: "",
          price: { minorUnits: 0, currency: "USD" },
          done: false,
        } as ItemData["itemDraft"]),
      },
      events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1" })) },
    }));
    answerItem({ item: milk });
    renderWithProviders(<Surface surface={inADialog} binding={binding} />);
    expect(() => renderWithProviders(<Surface surface={inADialog} binding={noVersion} />)).toThrow(
      'Button "save" sends /itemDraft/version, which local(...) never sets and no field edits: add version to ' +
        "its first value, or make the draft a copy of a record with draft(...)",
    );
  });
});
