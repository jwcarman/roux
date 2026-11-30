// Generated from the contract files by roux generate. Do not edit.

export interface AddThing {
  name: string;
  size: "small" | "large";
  madeOn: string;
  at?: string | null;
  tags?: string[];
  ownerIds?: string[];
}

export interface Added {
  id: string;
}

export type NoArgs = Record<string, never>;

export interface ThingArgs {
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
  things: { kind: "query"; args: ThingsArgs; row: ThingRow; dependsOn: ["thingsChanged"] };
}

export interface Commands {
  addThing: { input: AddThing; result: Added; emits: ["thingsChanged", "activityRecorded"] };
}

/** Each query's events and each command's, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    thing: { kind: "lookup", dependsOn: ["thingsChanged"] },
    thingCount: { kind: "lookup", dependsOn: ["thingsChanged"] },
    things: { kind: "query", dependsOn: ["thingsChanged"] },
  },
  commands: {
    addThing: { emits: ["thingsChanged", "activityRecorded"] },
  },
} as const;
