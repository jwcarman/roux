// The type check (`npm run typecheck`) is this file's test: a binding that does not fit its surface or the contract
// does not compile. Each `@ts-expect-error` fails the check if the line below it ever stops being an error; nothing here
// is run.
import { expectTypeOf } from "vitest";
import type { ItemsSurfaceData, ItemsSurfaceEvents } from "../a2ui/testdata/items.surface.gen";
import { surfaces, type Binding, type IsoDate, type Ref } from ".";
import type { z } from "zod";
import { commandSchemas, contract, type AddItem, type Commands, type Queries } from "./testdata/items.contract";
// The test router's routes type a page: /, /members, /members/$memberId, /ranks and /settings.
import "../testing/router";

const { bind } = surfaces<Queries, Commands>(contract);

const empty = { title: "", day: "" };

// A binding that fits: every path bound, every event bound or none(), a status arg (a union) bound to a string path.
const itemsBinding = bind<ItemsSurfaceData, ItemsSurfaceEvents>(({ d, query, local, command }) => ({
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

type ItemsTools = Parameters<Parameters<typeof bind<ItemsSurfaceData, ItemsSurfaceEvents>>[0]>[0];
const locals = ({ local }: ItemsTools) => ({
  itemsArgs: local({ search: "", when: "", status: "", assignee: "", pageIndex: 0, sortBy: "", sortDirection: "" }),
  draft: local(empty),
});

export const attempts = [
  // none() leaves an event for later.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A query whose answer lacks a field the surface shows: itemsWithoutStatus has no status.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error the surface shows items' status; itemsWithoutStatus does not answer it
      data: { counts: t.query("counts"), items: t.query("itemsWithoutStatus"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A path left unbound.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error counts is not bound
      data: { items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // An event left out.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error addItem is not bound
      events: {},
    })),
  // A command input missing a member.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error addItem's input needs a day
      events: { addItem: t.command("addItem", (item) => ({ title: item.title })) },
    })),
  // A query arg bound to a path of another type.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error counts is a lookup: it takes no pageIndex
      data: { counts: t.query("counts", { pageIndex: 0 }), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A lookup with no args takes none, not even from a path.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error counts takes no args
      data: { counts: t.query("counts", { bogus: t.d.draft.title }), items: t.query("items"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A name the contract does not have.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error there is no query named itemz
      data: { counts: t.query("counts"), items: t.query("itemz"), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // An event goes to a page of the app, and a command's success may end by going to one.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: { addItem: t.navigate("/members") },
    })),
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          onSuccess: [{ reset: t.d.draft }, { toast: "Item added" }, { navigate: "/members" }],
        }),
      },
    })),
  // A paged query with NoArgs takes the page's args from paths, and no filters.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      // @ts-expect-error recent takes no filters: its args are NoArgs
      data: { counts: t.query("counts"), items: t.query("recent", { status: "open" }), ...locals(t) },
      events: { addItem: t.none() },
    })),
  // A page the router does not know.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error there is no route /nowhere
      events: { addItem: t.navigate("/nowhere") },
    })),
  // A route with a param: a binding has nothing to fill it with.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      // @ts-expect-error /members/$memberId needs a memberId
      events: { addItem: t.navigate("/members/$memberId") },
    })),
  // A text arg reads the route's param; a number arg cannot.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: {
        counts: t.query("counts"),
        // @ts-expect-error pageIndex is a number; a route param is text
        items: t.query("items", { status: t.param("memberId"), pageIndex: t.param("page") }),
        ...locals(t),
      },
      events: { addItem: t.none() },
    })),
  // A command's success goes to a route with a param filled from its result, typed as the command answers.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          onSuccess: [{ navigate: "/members/$memberId", params: (added) => ({ memberId: added.id }) }],
        }),
      },
    })),
  // A route's params must all be filled, by their names.
  () =>
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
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
    bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
      data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
      events: {
        addItem: t.command("addItem", (item) => ({ title: item.title, day: item.day }), {
          // @ts-expect-error pageIndex holds a number
          onSuccess: [{ set: t.d.itemsArgs.pageIndex, value: "first" }],
        }),
      },
    })),
];

// The paths are the surface's: draft has a title, and no notes.
declare const d: Ref<ItemsSurfaceData>;
expectTypeOf(d.draft.title).toEqualTypeOf<Ref<string>>();
expectTypeOf(d.draft).not.toHaveProperty("notes");

expectTypeOf<IsoDate>().toEqualTypeOf<string>();

// url keeps a top-level path in the URL: text only, a word of the path's own words.
interface WeekData {
  items: ItemsSurfaceData["items"];
  week: IsoDate;
  view: "week" | "month";
  count: number;
}
const weekBinding = bind<WeekData, Record<string, never>>(({ query, local, url }) => ({
  data: { items: query("items"), week: url("week", ""), view: url("view", "week"), count: local(0) },
  events: {},
}));
expectTypeOf(weekBinding).toEqualTypeOf<Binding>();

export const urlAttempts = [
  () =>
    bind<WeekData, Record<string, never>>(({ query, url }) => ({
      // @ts-expect-error a URL holds text, not a number
      data: { items: query("items"), week: url("week", ""), view: url("view", "week"), count: url("count", 3) },
      events: {},
    })),
  () =>
    bind<WeekData, Record<string, never>>(({ query, local, url }) => ({
      // @ts-expect-error year is not one of the view's words
      data: { items: query("items"), week: url("week", ""), view: url("view", "year"), count: local(0) },
      events: {},
    })),
];

// A command's schema parses to what its input type says: the generated schema and the generated interface agree.
expectTypeOf<z.output<typeof commandSchemas.addItem>>().toExtend<AddItem>();

// A command has no errors path: the server's messages show under the fields that send each input.
bind<ItemsSurfaceData, ItemsSurfaceEvents>((t) => ({
  data: { counts: t.query("counts"), items: t.query("items"), ...locals(t) },
  events: {
    // @ts-expect-error errors is gone; a field's server message needs no path
    addItem: t.command("addItem", (item) => item, { errors: t.d.draft }),
  },
}));

// What a command's build gets is each entry as its input's rule reads it: an optional input's entry may be null (a
// blank), whatever the surface's data says the path holds.
type NotesEvents = { addItem: { title: string; day: string; notes: string } };
bind<Record<string, never>, NotesEvents>(({ command }) => ({
  data: {},
  events: {
    addItem: command("addItem", (item) => {
      expectTypeOf(item.notes).toEqualTypeOf<string | null>();
      expectTypeOf(item.title).toEqualTypeOf<string>();
      return { title: item.title, day: item.day, notes: item.notes };
    }),
  },
}));
bind<Record<string, never>, NotesEvents>(({ command }) => ({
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
bind<ItemEditData, ItemEditEvents>(({ query, draft, command }) => ({
  data: { item: query("item", { id: "i1" }), itemDraft: draft(query("item", { id: "i1" })) },
  events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1", done: false })) },
}));
bind<ItemEditData & { itemDraft: { colour: string } }, ItemEditEvents>(({ query, draft, command }) => ({
  data: {
    item: query("item", { id: "i1" }),
    // @ts-expect-error an item has no colour, so a draft of one can't hold it
    itemDraft: draft(query("item", { id: "i1" })),
  },
  events: { editItem: command("editItem", (edit) => ({ ...edit, id: "i1", done: false })) },
}));
