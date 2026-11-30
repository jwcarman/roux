// Generated from the contract files by roux generate. Do not edit.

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

export type NoArgs = Record<string, never>;

export interface NoteThing {
  title: string;
  note?: string | null;
  ids?: string[];
  count: number;
  weight: number;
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
}

export interface ThingsArgs {
  size?: "small" | "large";
  from?: string;
  owner?: string;
}

export interface Queries {
  thing: { kind: "lookup"; args: ThingArgs; row: ThingRow; dependsOn: ["thingsChanged"] };
  thingCount: { kind: "lookup"; args: NoArgs; row: Added; dependsOn: ["thingsChanged"] };
  thingHistory: { kind: "query"; args: ThingHistoryArgs; row: ActivityEntry; dependsOn: ["thingsChanged"] };
  things: { kind: "query"; args: ThingsArgs; row: ThingRow; dependsOn: ["thingsChanged"] };
}

export interface Commands {
  addThing: { input: AddThing; result: Added; emits: ["thingsChanged", "activityRecorded"] };
  noteThing: { input: NoteThing; result: Added; emits: ["thingsChanged"] };
  shapeThing: { input: ShapeThing; result: Added; emits: ["thingsChanged"] };
}

/** Each query's events and each command's, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    thing: { kind: "lookup", dependsOn: ["thingsChanged"] },
    thingCount: { kind: "lookup", dependsOn: ["thingsChanged"] },
    thingHistory: { kind: "query", dependsOn: ["thingsChanged"] },
    things: { kind: "query", dependsOn: ["thingsChanged"] },
  },
  commands: {
    addThing: { emits: ["thingsChanged", "activityRecorded"] },
    noteThing: { emits: ["thingsChanged"] },
    shapeThing: { emits: ["thingsChanged"] },
  },
} as const;
