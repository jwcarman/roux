// The type check (`npm run typecheck`) is this file's test: a binding that does not fit its surface or the contract
// does not compile. Each `@ts-expect-error` fails the check if the line below it ever stops being an error; nothing here
// is run.
import { expectTypeOf } from "vitest";
import type { ItemsSurface, ItemsSurfaceData } from "../a2ui/testdata/items.surface.gen";
import { surfaces, type Binding, type Ref } from ".";
import type { z } from "zod";
import {
  commandSchemas,
  contract,
  type AddItem,
  type Commands,
  type Queries,
  type Shaped,
} from "./testdata/items.contract";
// The test router's routes type a page: /, /members, /members/$memberId, /ranks and /settings.
import "../testing/router";

const { bind } = surfaces<Queries, Commands>(contract);

const empty = { title: "", day: "" };

// A binding that fits: every path bound, every event bound or none(), a status arg (a union) bound to a string path.
const itemsBinding = bind<ItemsSurface>(({ d, query, local, command }) => ({
  data: {
    counts: query("counts"),
    items: query("items", {
      when: d.itemsArgs.when,
      status: d.itemsArgs.status,
      assignee: d.itemsArgs.assignee,
      search: d.itemsArgs.search,
      pageIndex: d.itemsArgs.pageIndex,
      sortBy: d.itemsArgs.sortBy,
      sortDirection: d.itemsArgs.sortDirection,
      pageSize: 25,
    }),
    itemsArgs: local({
      search: "",
      when: "all",
      status: "",
      assignee: "anyone",
      pageIndex: 0,
      sortBy: "",
      sortDirection: "",
    }),
    draft: local(empty),
  },
  events: {
    addItem: command("addItem", (item) => ({ title: item.title, day: item.day }), {
      onSuccess: [{ reset: d.draft }, { set: d.itemsArgs.pageIndex, value: 0 }, { toast: "Item added" }],
    }),
  },
}));
expectTypeOf(itemsBinding).toEqualTypeOf<Binding>();

/** The items surface without its data block's sources: any source may fill a path. */
type LooseItems = Shaped<ItemsSurfaceData, ItemsSurface["events"]>;

type ItemsTools = Parameters<Parameters<typeof bind<ItemsSurface>>[0]>[0];
const locals = ({ local }: ItemsTools) => ({
  itemsArgs: local({ search: "", when: "", status: "", assignee: "", pageIndex: 0, sortBy: "", sortDirection: "" }),
  draft: local(empty),
});

export const attempts = [
  // none() leaves an event for later.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A query whose answer lacks a field the surface shows: itemsWithoutStatus has no status.
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error the surface shows items' status; itemsWithoutStatus does not answer it
      data: { counts: t.query("counts"), items: t.query("itemsWithoutStatus"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A path left unbound.
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error counts is not bound
      data: { items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // An event left out.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error addItem is not bound
      events: {},
    })),
  // A command input missing a member.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error addItem's input needs a day
      events: { addItem: t.command("addItem", (item) => ({ title: item.title })) },
    })),
  // A query arg bound to a path of another type.
  () =>
    bind<ItemsSurface>((t) => ({
      data: {
        counts: t.query("counts"),
        // @ts-expect-error pageIndex is a number; draft.title holds a string
        items: t.query("items", { pageIndex: t.d.draft.title }),
        ...locals(t),
      },
      events: { addItem: t.none() },
    })),
  // A literal arg outside its union.
  () =>
    bind<ItemsSurface>((t) => ({
      data: {
        counts: t.query("counts"),
        // @ts-expect-error status is "open" or "done"
        items: t.query("items", { status: "closed" }),
        ...locals(t),
      },
      events: { addItem: t.none() },
    })),
  // A lookup is not paged.
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error counts is a lookup: it takes no pageIndex
      data: { counts: t.query("counts", { pageIndex: 0 }), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A lookup with no args takes none, not even from a path.
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error counts takes no args
      data: { counts: t.query("counts", { bogus: t.d.draft.title }), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A name the contract does not have.
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error there is no query named itemz
      data: { counts: t.query("counts"), items: t.query("itemz"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // An event goes to a page of the app, and a command's success may end by going to one.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: { addItem: t.navigate("/members") },
    })),
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          onSuccess: [{ reset: t.d.draft }, { toast: "Item added" }, { navigate: "/members" }],
        }),
      },
    })),
  // A paged query with NoArgs takes the page's args from paths, and no filters (a surface naming no sources).
  () =>
    bind<LooseItems>((t) => ({
      data: {
        counts: t.query("counts"),
        items: t.query("recent", {
          pageIndex: t.d.itemsArgs.pageIndex,
          sortBy: t.d.itemsArgs.sortBy,
          sortDirection: t.d.itemsArgs.sortDirection,
          search: t.d.itemsArgs.search,
          pageSize: 25,
        }),
        ...locals(t),
      },
      events: { addItem: t.none() },
    })),
  () =>
    bind<LooseItems>((t) => ({
      // @ts-expect-error recent takes no filters: its args are NoArgs
      data: { counts: t.query("counts"), items: t.query("recent", { status: "open" }), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A page the router does not know.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error there is no route /nowhere
      events: { addItem: t.navigate("/nowhere") },
    })),
  // A route with a param: a binding has nothing to fill it with.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error /members/$memberId needs a memberId
      events: { addItem: t.navigate("/members/$memberId") },
    })),
  // A route param fills a key of data, which args read: it is no arg's value itself.
  () =>
    bind<ItemsSurface>((t) => ({
      data: {
        counts: t.query("counts"),
        // @ts-expect-error a route param is a source of data, not an arg's value
        items: t.query("items", { status: t.param("memberId") }),
        ...locals(t),
      },
      events: { addItem: t.none() },
    })),
  // A command's build takes what the event carries, and nothing from the route.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error build takes only the context
      events: { addItem: t.command("addItem", (_item: object, route: Record<string, string>) => ({ title: route.x })) },
    })),
  // A command's success goes to a route with a param filled from its result, typed as the command answers.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          onSuccess: [{ navigate: "/members/$memberId", params: (added) => ({ memberId: added.id }) }],
        }),
      },
    })),
  // A route's params must all be filled, by their names.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          // @ts-expect-error /members/$memberId takes memberId, not id
          onSuccess: [{ navigate: "/members/$memberId", params: (added) => ({ id: added.id }) }],
        }),
      },
    })),
  // The result has only what the command answers.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          onSuccess: [
            // @ts-expect-error addItem answers an id, not a name
            { navigate: "/members/$memberId", params: (added: { name: string }) => ({ memberId: added.name }) },
          ],
        }),
      },
    })),
  // Going to another page ends a command's success: nothing comes after it.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          // @ts-expect-error the toast would never show: navigate comes last
          onSuccess: [{ navigate: "/members" }, { toast: "Item added" }],
        }),
      },
    })),
  // A set step's value must fit its path.
  () =>
    bind<ItemsSurface>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          // @ts-expect-error pageIndex holds a number
          onSuccess: [{ set: t.d.itemsArgs.pageIndex, value: "first" }],
        }),
      },
    })),
];

// The data block names each path's source: a binding that fills a path another way does not compile.
export const sourceAttempts = [
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error the data block fills items from the items query; recent answers the same rows, but isn't it
      data: { counts: t.query("counts"), items: t.query("recent"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  () =>
    bind<ItemsSurface>((t) => ({
      // @ts-expect-error counts is the counts query's answer, not kept on the page
      data: { counts: t.local({ open: 0, overdue: 0, today: 0 }), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
];

// A path the data block keeps in the URL takes the parameter it names; a draft is a draft.
type WeekSurface = { data: { week: string }; events: Record<string, never>; sources: { week: { url: "week" } } };
expectTypeOf(
  bind<WeekSurface>(({ url }) => ({ data: { week: url("week", "") }, events: {} })),
).toEqualTypeOf<Binding>();
type EditSurface = {
  data: { itemId: string; edit: { title: string } };
  events: Record<string, never>;
  sources: { itemId: { param: "itemId" }; edit: { draft: "item" } };
};
expectTypeOf(
  bind<EditSurface>(({ d, query, draft, param }) => ({
    data: { itemId: param("itemId"), edit: draft(query("item", { id: d.itemId })) },
    events: {},
  })),
).toEqualTypeOf<Binding>();
export const keptAttempts = [
  // @ts-expect-error the data block keeps week in the URL's week, not day
  () => bind<WeekSurface>(({ url }) => ({ data: { week: url("day", "") }, events: {} })),
  () =>
    bind<EditSurface>(({ local, param }) => ({
      // @ts-expect-error edit is a draft of a record, not a value kept on the page
      data: { itemId: param("itemId"), edit: local({ title: "" }) },
      events: {},
    })),
  () =>
    bind<EditSurface>(({ d, local, query, draft }) => ({
      // @ts-expect-error itemId is the route's $itemId, filled by param()
      data: { itemId: local(""), edit: draft(query("item", { id: d.itemId })) },
      events: {},
    })),
  () =>
    bind<EditSurface>(({ d, query, draft, param }) => ({
      // @ts-expect-error the data block reads $itemId, not $id
      data: { itemId: param("id"), edit: draft(query("item", { id: d.itemId })) },
      events: {},
    })),
];

// The paths are the surface's: draft has a title, and no notes.
declare const d: Ref<ItemsSurfaceData>;
expectTypeOf(d.draft.title).toEqualTypeOf<Ref<string>>();
expectTypeOf(d.draft).not.toHaveProperty("notes");

// url keeps a top-level path in the URL: text only, a word of the path's own words.
interface WeekData {
  items: ItemsSurfaceData["items"];
  week: string;
  view: "week" | "month";
  count: number;
}
const weekBinding = bind<Shaped<WeekData, Record<string, never>>>(({ query, local, url }) => ({
  data: { items: query("items"), week: url("week", ""), view: url("view", "week"), count: local(0) },
  events: {},
}));
expectTypeOf(weekBinding).toEqualTypeOf<Binding>();

export const urlAttempts = [
  () =>
    bind<Shaped<WeekData, Record<string, never>>>(({ query, url }) => ({
      // @ts-expect-error a URL holds text, not a number
      data: { items: query("items"), week: url("week", ""), view: url("view", "week"), count: url("count", 3) },
      events: {},
    })),
  () =>
    bind<Shaped<WeekData, Record<string, never>>>(({ query, local, url }) => ({
      // @ts-expect-error year is not one of the view's words
      data: { items: query("items"), week: url("week", ""), view: url("view", "year"), count: local(0) },
      events: {},
    })),
];

// A command's schema parses to what its input type says: the generated schema and the generated interface agree.
expectTypeOf<z.output<typeof commandSchemas.addItem>>().toExtend<AddItem>();

// A command has no errors path: the server's messages show under the fields that send each input.
bind<ItemsSurface>((t) => ({
  data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
  events: {
    // @ts-expect-error errors is gone; a field's server message needs no path
    addItem: t.command("addItem", (item) => item, { errors: t.d.draft }),
  },
}));

// What a command's build gets is each entry as its input's rule reads it: an optional input's entry may be null (a
// blank), whatever the surface's data says the path holds.
type NotesEvents = { addItem: { title: string; day: string; notes: string } };
bind<Shaped<Record<string, never>, NotesEvents>>(({ command }) => ({
  data: {},
  events: {
    addItem: command("addItem", (item) => {
      expectTypeOf(item.notes).toEqualTypeOf<string | null>();
      expectTypeOf(item.title).toEqualTypeOf<string>();
      return { title: item.title, day: item.day, notes: item.notes };
    }),
  },
}));
bind<Shaped<Record<string, never>, NotesEvents>>(({ command }) => ({
  data: {},
  events: {
    // @ts-expect-error notes may be null: a blank optional input is read as null
    addItem: command("addItem", (item) => ({ title: item.title, day: item.day, notes: item.notes.slice(0, 5) })),
  },
}));

// A draft copies a record that has every field it holds, whatever kind the field holds it as (a price as its text).
interface ItemEditData {
  item: { title: string };
  itemDraft: { title: string; price: string; version: number };
}
interface ItemEditEvents {
  editItem: { title: string; price: string; version: number };
}
bind<Shaped<ItemEditData, ItemEditEvents>>(({ query, draft, command }) => ({
  data: { item: query("item", { id: "i1" }), itemDraft: draft(query("item", { id: "i1" })) },
  events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1", done: false })) },
}));
bind<Shaped<ItemEditData & { itemDraft: { colour: string } }, ItemEditEvents>>(({ query, draft, command }) => ({
  data: {
    item: query("item", { id: "i1" }),
    // @ts-expect-error an item has no colour, so a draft of one can't hold it
    itemDraft: draft(query("item", { id: "i1" })),
  },
  events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1", done: false })) },
}));
