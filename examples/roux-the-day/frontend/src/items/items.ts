import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { getJson, sendJson } from "@jwcarman/roux-web/api";
import type { z } from "zod";
import type { ItemDetail } from "../api";
import { commandSchemas } from "../contract.gen";
import { moneyInputOf, type MultiSelectOption } from "@jwcarman/roux-web/form";
import type { Money } from "@jwcarman/roux-web/money";
import type { PageDto } from "@jwcarman/roux-web/paging";
import type { User } from "@jwcarman/roux-web/users";
import { queryKeys } from "../queryKeys";

/** What a write sends. */
export interface ItemBody {
  title: string;
  notes: string | null;
  day: string;
  at: string | null;
  assigneeIds: string[];
  /** Minutes; null: no estimate. */
  estimate: number | null;
  /** In the organization's currency; null: no cost. */
  cost: Money | null;
  /** When it was finished (ISO); null: not logged. */
  finishedAt: string | null;
  done: boolean | null;
  version?: number;
}

/** A command's answer: what it returns, beside the events it emitted. */
type Answer<T> = { result: T };

/** The items' queries and commands (internal/items/cqrs.go): one function each. */
export const itemsApi = {
  get: (id: string, signal?: AbortSignal) => getJson<ItemDetail>("queries/item", { params: { id }, signal }),
  update: async (id: string, body: ItemBody) =>
    (await sendJson<Answer<ItemDetail>>("POST", "commands/updateItem", { ...body, id })).result,
  remove: async (id: string) => {
    await sendJson<Answer<{ id: string }>>("POST", "commands/deleteItem", { id });
  },
};

/** An item, for its page's loader and the page. */
export function itemQuery(id: string) {
  return queryOptions({
    queryKey: queryKeys.items.detail(id),
    queryFn: ({ signal }) => itemsApi.get(id, signal),
  });
}

/** Who an item may be assigned to: the team's active members, by name (the first 100). */
export const teamQuery = queryOptions({
  queryKey: queryKeys.team.active(),
  queryFn: async ({ signal }) =>
    (
      await getJson<PageDto<User>>("roux/users", {
        params: { status: "ACTIVE", pageSize: 100, sortBy: "NAME" },
        signal,
      })
    ).data,
});

/** An item's form: updateItem's input in the contract (its rules and words), less what the page supplies. */
export const itemSchema = commandSchemas.updateItem.omit({ id: true, version: true });

export type ItemValues = z.input<typeof itemSchema>;
type ItemOutput = z.output<typeof itemSchema>;

/** An item's values, to edit it. */
export function valuesOf(item: ItemDetail): ItemValues {
  return {
    title: item.title,
    notes: item.notes,
    day: item.day,
    at: item.at ?? "",
    assigneeIds: item.assignees.map((person) => person.id),
    estimate: item.estimate ?? undefined,
    cost: moneyInputOf(item.cost),
    finishedAt: item.finishedAt ?? "",
    done: item.done,
  };
}

/** What the form's output sends: a blank time is all day; a browser may give seconds, which the server refuses. */
export function bodyOf(values: ItemOutput, version?: number): ItemBody {
  return {
    title: values.title,
    notes: values.notes,
    day: values.day,
    at: values.at?.slice(0, 5) ?? null,
    assigneeIds: values.assigneeIds,
    estimate: values.estimate,
    cost: values.cost,
    finishedAt: values.finishedAt,
    done: values.done,
    version,
  };
}

/**
 * The items surface's queries (its `<Surface>` keys them `["queries", name, args]`): a change here refreshes them
 * too, so coming back to the list never shows a changed or deleted item from the cache first.
 */
const SURFACE_QUERIES = [
  ["queries", "items"],
  ["queries", "itemCounts"],
] as const;

/** Changes item `id` from `version`; a change made since answers 409. The lists, the surface and it refresh. */
export const updateItem = (id: string, version: number) =>
  mutationOptions({
    mutationFn: (values: ItemOutput) => itemsApi.update(id, bodyOf(values, version)),
    meta: {
      refreshes: [queryKeys.items.lists(), queryKeys.items.detail(id), ...SURFACE_QUERIES],
    },
  });

/** Deletes item `id`; the lists and the surface refresh. */
export const deleteItem = (id: string) =>
  mutationOptions({
    mutationFn: () => itemsApi.remove(id),
    meta: { refreshes: [queryKeys.items.lists(), ...SURFACE_QUERIES] },
  });

/** Who may be assigned: the team's active members, then anyone on the item since deactivated, kept but not offered. */
export function assigneeOptions(
  team: { id: string; displayName: string }[],
  current: { id: string; name: string; active: boolean }[] = [],
): MultiSelectOption[] {
  const active: MultiSelectOption[] = team.map((member) => ({ value: member.id, label: member.displayName }));
  const gone = current
    .filter((person) => !person.active && !active.some((member) => member.value === person.id))
    .map((person) => ({ value: person.id, label: person.name, inactive: true }));
  return [...active, ...gone];
}
