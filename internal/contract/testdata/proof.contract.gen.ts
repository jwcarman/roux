// Generated from the contract files by roux generate. Do not edit.

import { z } from "zod";
import { boolean, date, email, id, integer, list, moment, money, number, oneOf, phone, text, time } from "@jwcarman/roux-web/form";
import type { Money } from "@jwcarman/roux-web/money";

export interface ActivityEntry {
  id: string;
  occurredAt: string;
  type: string;
  description: string;
  actorId: string | null;
  actorName: string;
  details: unknown;
}

export interface AddThing {
  name: string;
  size: string;
  madeOn: string;
  at?: string | null;
  tags?: string[];
  ownerIds?: string[];
}

export interface Added {
  id: string;
}

export interface LikeThing {
  token: string;
  note: string;
}

export type NoArgs = Record<string, never>;

export interface NoteThing {
  title: string;
  note?: string | null;
  ids?: string[];
  count: number;
  weight: number;
}

export interface PriceThing {
  name: string;
  price: Money;
  tip?: Money | null;
}

export interface ShapeThing {
  day: string;
  at: string;
  count: number;
  weight: number;
  flag: boolean;
  owner: string;
  when: string;
  size: string;
  label: string;
  mail: string;
  call: string;
}

export interface SharedPartArgs {
  token: string;
  part: string;
}

export interface SharedThingArgs {
  token: string;
}

export interface SharedThingsArgs {
  token: string;
}

export interface ThingArgs {
  id: string;
}

export interface ThingHistoryArgs {
  id: string;
}

export interface ThingRow {
  id: string;
  name: string;
  size: "small" | "large";
  madeOn: string;
  at: string | null;
  tags: string[];
  count: number;
  price: number;
  fragile: boolean;
  addedAt: string;
  cost: Money | null;
}

export interface ThingsArgs {
  size?: "small" | "large";
  from?: string;
  owner?: string;
  maker?: string;
  line?: string;
}

export interface Queries {
  sharedPart: { kind: "lookup"; args: SharedPartArgs; row: Added; dependsOn: [] };
  sharedThing: { kind: "lookup"; args: SharedThingArgs; row: Added; dependsOn: ["thingsChanged"] };
  sharedThings: { kind: "query"; args: SharedThingsArgs; row: ThingRow; dependsOn: [] };
  thing: { kind: "lookup"; args: ThingArgs; row: ThingRow; dependsOn: ["thingsChanged"] };
  thingCount: { kind: "lookup"; args: NoArgs; row: Added; dependsOn: ["thingsChanged"] };
  thingHistory: { kind: "query"; args: ThingHistoryArgs; row: ActivityEntry; dependsOn: ["thingsChanged"] };
  things: { kind: "query"; args: ThingsArgs; row: ThingRow; dependsOn: ["thingsChanged"] };
}

export interface Commands {
  addThing: { input: AddThing; result: Added; emits: ["thingsChanged", "activityRecorded"] };
  likeThing: { input: LikeThing; result: Added; emits: ["thingsChanged"] };
  noteThing: { input: NoteThing; result: Added; emits: ["thingsChanged"] };
  priceThing: { input: PriceThing; result: Added; emits: ["thingsChanged"] };
  shapeThing: { input: ShapeThing; result: Added; emits: ["thingsChanged"] };
}

/** Each command's input rules, the contract's, in the server's words: a form validates with them. */
export const commandSchemas = {
  addThing: z.object({
    name: text(),
    size: oneOf(["small", "large"]),
    madeOn: date(),
    at: time().optional(),
    tags: list(text()),
    ownerIds: list(id()),
  }),
  likeThing: z.object({
    token: text(),
    note: text().max(20),
  }),
  noteThing: z.object({
    title: text().max(5),
    note: text().max(5).optional(),
    ids: list(id()).min(1).max(2),
    count: integer().min(1),
    weight: number().max(10),
  }),
  priceThing: z.object({
    name: text(),
    price: money(),
    tip: money().optional(),
  }),
  shapeThing: z.object({
    day: date(),
    at: time(),
    count: integer(),
    weight: number(),
    flag: boolean(),
    owner: id(),
    when: moment(),
    size: oneOf(["small", "large"]),
    label: text(),
    mail: email(),
    call: phone(),
  }),
} as const;

/** Each query's events and each command's events and input rules, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    sharedPart: { kind: "lookup", dependsOn: [] },
    sharedThing: { kind: "lookup", dependsOn: ["thingsChanged"] },
    sharedThings: { kind: "query", dependsOn: [] },
    thing: { kind: "lookup", dependsOn: ["thingsChanged"] },
    thingCount: { kind: "lookup", dependsOn: ["thingsChanged"] },
    thingHistory: { kind: "query", dependsOn: ["thingsChanged"] },
    things: { kind: "query", dependsOn: ["thingsChanged"] },
  },
  commands: {
    addThing: { emits: ["thingsChanged", "activityRecorded"], input: commandSchemas.addThing },
    likeThing: { emits: ["thingsChanged"], input: commandSchemas.likeThing },
    noteThing: { emits: ["thingsChanged"], input: commandSchemas.noteThing },
    priceThing: { emits: ["thingsChanged"], input: commandSchemas.priceThing },
    shapeThing: { emits: ["thingsChanged"], input: commandSchemas.shapeThing },
  },
} as const;
