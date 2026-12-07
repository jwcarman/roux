// Binds a surface (its A2UI JSON) to the app's typed queries and commands. The surface's generated types say what each
// top-level path holds and what each event carries; the app's contract says what each query answers and each command
// takes. The compiler checks one against the other: every path is bound, a query's answer has every field the surface
// shows, every event is bound (to a command or a page) or left for later with none(), a command's input is built from
// what its event carries, and a page is a route of the app.
import type { LinkProps } from "@tanstack/react-router";
import type { z } from "zod";
import type { ConfirmOptions } from "../feedback/ConfirmProvider";
import type { Pagination } from "./values";

/**
 * The runtime half of the app's generated contract (`contract` in contract.gen.ts): what to refetch after a command,
 * and each command's input rules (`commandSchemas`), which its form's fields take.
 */
export type ContractEvents = {
  queries: Record<string, { kind: "query" | "lookup"; dependsOn: readonly string[] }>;
  commands: Record<string, { emits: readonly string[]; input: z.ZodObject<Record<string, z.core.$ZodType>> }>;
};

type QueryContract = { kind: "query" | "lookup"; args: object; row: unknown };
type CommandContract = { input: unknown };
type InputOf<C, N extends keyof C> = C[N] extends { input: infer I } ? I : never;
type ResultOf<C, N extends keyof C> = C[N] extends { result: infer R } ? R : unknown;
/** What `build` gets: each entry the command takes, as its input's rule reads it (an optional blank is null). */
type ReadBy<X, I> = { [K in keyof X]: K extends keyof I ? Exclude<I[K], undefined> : X[K] };

// ---- Typed paths into the surface's data ----

const PATH = Symbol("path");
declare const VALUE: unique symbol;

type Fields<V> =
  NonNullable<V> extends readonly unknown[]
    ? object
    : NonNullable<V> extends object
      ? { readonly [K in keyof NonNullable<V> & string]-?: Ref<NonNullable<V>[K]> }
      : object;

/** A path into the surface's data holding a `V`: `d.itemsArgs.pageIndex` is `/itemsArgs/pageIndex`. */
export type Ref<V> = { readonly [PATH]: string; readonly [VALUE]?: V } & Fields<V>;

const refs = new WeakSet<object>();
function ref<V>(path: string): Ref<V> {
  const made = new Proxy({} as Ref<V>, {
    get: (_target, key) => (key === PATH ? path : ref(`${path}/${String(key)}`)),
  });
  refs.add(made);
  return made;
}
const isRef = (value: unknown): value is Ref<unknown> => refs.has(value as object);
const pathOf = (r: Ref<unknown>): string => r[PATH];

// ---- The page's route params ----

const PARAM = Symbol("param");
/** A route param of the page (`$estimateId` in `/estimates/$estimateId`), read by name; made by `param`. */
export type RouteParam = { readonly [PARAM]: string };
// Every param() made, as refs are: a value is a param only if param() made it.
const params = new WeakSet<object>();
const isParam = (value: unknown): value is RouteParam => params.has(value as object);

// ---- Sources: a query, or a value the surface keeps itself ----

declare const ANSWER: unique symbol;

type Answer<Q, N extends keyof Q> = Q[N] extends { kind: "query"; row: infer R }
  ? { data: R[]; pagination: Pagination }
  : Q[N] extends { row: infer R }
    ? R
    : never;

/** An arg's value: written, or read from a path. A word from a set (a string union) may be read from any text path. */
// never (an arg of NoArgs, Record<string, never>) takes nothing: without the first guard it would take a text path.
// A text arg (an id, a word from a set) may also be read from the page's route param.
type ArgValue<V> = [V] extends [never]
  ? never
  : V | Ref<V> | ([NonNullable<V>] extends [string] ? Ref<string> | RouteParam : never);
type PageArgs = {
  pageIndex?: ArgValue<number>;
  pageSize?: ArgValue<number>;
  sortBy?: ArgValue<string>;
  sortDirection?: ArgValue<"ASC" | "DESC">;
  search?: ArgValue<string>;
};
// A query or lookup's own args. NoArgs (Record<string, never>) has none: mapped, its index signature would refuse
// every key, a paged query's pageIndex among them, so a query with NoArgs takes only the page's args.
type FiltersOf<A> = string extends keyof A ? unknown : { [Arg in keyof A]?: ArgValue<A[Arg]> };
type ArgsOf<Q, N extends keyof Q> = Q[N] extends { kind: infer K; args: infer A }
  ? K extends "query"
    ? FiltersOf<A> & PageArgs
    : { [Arg in keyof A]?: ArgValue<A[Arg]> }
  : never;

/** A path filled from the query `N`; `R` is what the query answers, so it must have what the surface shows. */
export type QuerySource<R, N extends string = string> = {
  query: N;
  args: Record<string, unknown>;
  readonly [ANSWER]?: R;
};
/** A path the surface keeps itself, starting at `value`. */
export type LocalSource<V> = { value: V };
/** A path kept in the URL's search parameter `url` (`P`), starting at `value` when the URL has none. */
export type UrlSource<V, P extends string = string> = { url: P; value: V };
declare const RECORD: unique symbol;
/** A path the surface keeps as a copy of the record `draft` (a query's answer, an `R`), for a Form that edits it. */
export type DraftSource<R> = { draft: QuerySource<unknown>; readonly [RECORD]?: R };
/** What a draft's record must have: every field the draft holds, whatever its kind there. */
type DraftOf<V> = DraftSource<{ [F in keyof NonNullable<V>]-?: unknown }>;

// ---- Events: a command, a page to go to, or nothing yet ----

/**
 * A page of the app to go to: a route the app's router knows (a typo does not compile). A route with a `$param` is not
 * one here: only a command's success, which has a result to fill it from, goes to one (`NavigateStep`).
 */
type Page = Exclude<LinkProps["to"], `${string}$${string}` | undefined>;
/** A route of the app with `$params`: `/estimates/$estimateId`. */
type ParamPage = Extract<LinkProps["to"], `${string}$${string}`>;
/** The names of a route's `$params`: `estimateId` for `/estimates/$estimateId`. */
type ParamsOf<P> = P extends `${string}$${infer Name}/${infer Rest}`
  ? Name | ParamsOf<Rest>
  : P extends `${string}$${infer Name}`
    ? Name
    : never;

/** What follows a command's success, in order: a path back to its first value, a path set, a success toast. */
export type Step =
  | { reset: Ref<unknown> }
  | { set: Ref<number>; value: number }
  | { set: Ref<string>; value: string }
  | { set: Ref<boolean>; value: boolean }
  | { toast: string };
/**
 * The last thing after a command's success, if any: going to another page, or to a page with `$params` filled from
 * the command's result (`{ navigate: "/estimates/$estimateId", params: (made) => ({ estimateId: made.id }) }`).
 */
export type NavigateStep<R = unknown> =
  | { navigate: Page }
  | { [P in ParamPage]: { navigate: P; params: (result: R) => Record<ParamsOf<P>, string> } }[ParamPage];

/** An event bound to a command; `X` is what the event carries, which the command's input is built from. */
export type CommandBinding<X> = {
  command: string;
  build: (context: X, route: Readonly<Record<string, string>>) => unknown;
  confirm?: ConfirmOptions;
  onSuccess?: Steps<never>;
};
/** The steps after a command's success, whose result is `R`: a navigate, if there is one, comes last. */
export type Steps<R = unknown> = Step[] | [...Step[], NavigateStep<R>];
/** An event that goes to another page. */
export type NavigateBinding = { navigate: Page };
/** An event left for later: running it says it is not bound yet. */
export type Unbound = Record<string, never>;

/**
 * What a binding is written with: `d` (the surface's data as typed paths), `query`, `local`, `draft`, `url`, `param`,
 * `command`, `navigate` and `none`.
 */
export type Tools<D, Q, C> = {
  /** The surface's data, as typed paths. */
  d: Ref<D>;
  /** Fills a path from the query `name`; an arg read from a path refetches when that path changes. */
  query: <N extends keyof Q & string>(name: N, args?: ArgsOf<Q, N>) => QuerySource<Answer<Q, N>, N>;
  /** A path the surface keeps itself, starting at `initial`. */
  local: <V>(initial: V) => LocalSource<V>;
  /**
   * A path the surface keeps as a copy of the record `record` answers (`query("customer", { id: param("customerId") })`,
   * fetched once however many paths read it), for a Form that edits it: copied when the record first comes, again each
   * time a Dialog whose Form edits it opens, and by a `reset` step, each field as its field holds it (an amount as its
   * text, a missing text as ""). Its other fields, the record's `version` among them, are copied as they are, for the
   * submit to send. The record must have every field the draft holds.
   */
  draft: <R>(record: QuerySource<R>) => DraftSource<NonNullable<R>>;
  /**
   * A path kept in the URL's search parameter `param`, so a refresh or a shared link keeps it: it starts from the URL,
   * or `initial` when the URL has none; a change goes into the URL (a new history entry, so Back undoes it), and Back
   * or a link changes it. At `initial` it is left out of the URL. Text only: the URL holds text.
   */
  url: <V extends string, P extends string>(param: P, initial: V) => UrlSource<V, P>;
  /**
   * The page's route param `name` (`estimateId` on `/estimates/$estimateId`), as a query's arg: the query refetches
   * when the route's param changes. A surface whose route has no such param refuses to start, naming it.
   */
  param: (name: string) => RouteParam;
  /**
   * Runs the command `name` with the input `build` makes from what the event carries, each entry first read by its
   * input's rule (text trimmed, an optional blank as null), and from the page's route params, by name (a detail
   * page's `route.customerId` on `/customers/$customerId`; one the route lacks throws, naming it). The server's message for an input shows under the field
   * that sends it, or in a toast when none does; `onSuccess` runs after the queries the command affects are refetched.
   * `confirm` asks first, in the app's one confirmation dialog (`useConfirm`'s): the command is sent only when the
   * person confirms (`{ title: "Delete this item?", message: "…", confirmLabel: "Delete", destructive: true }`).
   */
  command: <N extends keyof C & string, X>(
    name: N,
    build: (context: ReadBy<X, InputOf<C, N>>, route: Readonly<Record<string, string>>) => InputOf<C, N>,
    then?: { confirm?: ConfirmOptions; onSuccess?: Steps<ResultOf<C, N>> },
  ) => CommandBinding<X>;
  /** Goes to the page `to`, a route of the app. */
  navigate: (to: Page) => NavigateBinding;
  /** Leaves an event for later. */
  none: () => Unbound;
};

/**
 * A surface's types, as its generated `.surface.gen.ts` writes them (`ItemsSurface`): its data by top-level path, its
 * events' contexts, and what fills each path, from the surface's data block.
 */
export type SurfaceTypes = { data: object; events: object; sources: object };

/**
 * The source the surface's data block names for a path holding `V`: its query, its URL parameter, a draft, or a value
 * kept on the page (a form, a query's args, page state). A path the data block doesn't name takes any source.
 */
type SourceFor<S, K, V> = K extends keyof S
  ? S[K] extends { query: infer N extends string }
    ? QuerySource<V, N>
    : S[K] extends { url: infer P extends string }
      ? UrlSource<V & string, P>
      : S[K] extends { draft: string }
        ? DraftOf<V>
        : LocalSource<V>
  : QuerySource<V> | LocalSource<V> | UrlSource<V & string> | DraftOf<V>;

/** A surface's binding: each top-level path from its source, a command, navigate or none() for every event. */
export type BindingSpec<S extends SurfaceTypes> = {
  data: { [K in keyof S["data"]]-?: SourceFor<S["sources"], K, S["data"][K]> };
  events: { [K in keyof S["events"]]-?: CommandBinding<S["events"][K]> | NavigateBinding | Unbound };
};

// ---- What the runtime interprets ----

declare const BINDING: unique symbol;
/** A surface bound to the app's queries and commands, for `<Surface>`; made by `bind`. */
export type Binding = { readonly [BINDING]: true };

/** An arg read from a path, written, or read from the page's route param. */
export type Arg = { path: string } | { value: unknown } | { param: string };
export type Port = { path: string; query: string; args: Record<string, Arg> };
export type Effect =
  | { reset: string }
  | { set: string; value: unknown }
  | { toast: string }
  | { navigate: string; params?: (result: unknown) => Record<string, string> };
export type CommandWiring = {
  command: string;
  build: (context: Record<string, unknown>, route: Readonly<Record<string, string>>) => unknown;
  confirm?: ConfirmOptions;
  onSuccess: Effect[];
};
export type EventWiring = CommandWiring | { navigate: string };
/** A top-level path kept in the URL's search parameter `param`; `initial` is its value when the URL has none. */
export type UrlPath = { path: string; param: string; initial: string };
export type Wiring = {
  contract: ContractEvents;
  ports: Port[];
  urls: UrlPath[];
  /** Top-level paths (`path`) each kept as a copy of the record its query answers. */
  drafts: Port[];
  initial: Record<string, unknown>;
  events: Record<string, EventWiring>;
};

export const wiringOf = (binding: Binding): Wiring => binding as unknown as Wiring;

/** A navigate step as the runtime keeps it: its route, and the params its result fills, if any. */
type NavigateWiring = { navigate: string; params?: (result: never) => Record<string, string> };

function effectOf(step: Step | NavigateWiring): Effect {
  if ("reset" in step) return { reset: pathOf(step.reset) };
  if ("set" in step) return { set: pathOf(step.set), value: step.value };
  // A toast as it is, or a navigate whose params reads the result of the command its step follows, which the
  // runtime passes it.
  return step as Effect;
}

function argOf(value: unknown): Arg {
  if (isRef(value)) return { path: pathOf(value) };
  if (isParam(value)) return { param: value[PARAM] };
  return { value };
}

/** The query a path is filled from, its args read from paths, written, or read from the route. */
function portOf(path: string, source: QuerySource<unknown>): Port {
  const args = Object.entries(source.args).map(([arg, value]) => [arg, argOf(value)]);
  return { path, query: source.query, args: Object.fromEntries(args) as Record<string, Arg> };
}

function bindWith<S extends SurfaceTypes, Q, C>(
  contract: ContractEvents,
  spec: (tools: Tools<S["data"], Q, C>) => BindingSpec<S>,
): Binding {
  const tools: Tools<S["data"], Q, C> = {
    d: ref<S["data"]>(""),
    query: (name, args) => ({ query: name, args: { ...args } }),
    local: (value) => ({ value }),
    draft: (record) => ({ draft: record }),
    url: (param, value) => ({ url: param, value }),
    param: (name) => {
      const made: RouteParam = { [PARAM]: name };
      params.add(made);
      return made;
    },
    // build reads the context after run has read each entry by its rule (ReadBy); stored, it takes what run gives.
    command: (name, build, then) => ({
      command: name,
      build: build as (context: unknown, route: Readonly<Record<string, string>>) => unknown,
      ...then,
    }),
    navigate: (to) => ({ navigate: to }),
    none: () => ({}),
  };
  const { data, events } = spec(tools);
  const wiring: Wiring = { contract, ports: [], urls: [], drafts: [], initial: {}, events: {} };
  type Source = QuerySource<unknown> | LocalSource<unknown> | UrlSource<string> | DraftSource<unknown>;
  for (const [name, source] of Object.entries<Source>(data)) {
    if ("draft" in source) {
      wiring.drafts.push(portOf(`/${name}`, source.draft));
    } else if ("url" in source) {
      wiring.initial[name] = source.value;
      wiring.urls.push({ path: `/${name}`, param: source.url, initial: source.value });
    } else if ("value" in source) {
      wiring.initial[name] = source.value;
    } else {
      wiring.ports.push(portOf(`/${name}`, source));
    }
  }
  for (const [name, binding] of Object.entries(
    events as Record<string, CommandBinding<Record<string, unknown>> | NavigateBinding | Unbound>,
  )) {
    if ("navigate" in binding) {
      wiring.events[name] = { navigate: binding.navigate };
    } else if ("command" in binding) {
      wiring.events[name] = {
        command: binding.command,
        build: binding.build,
        ...(binding.confirm ? { confirm: binding.confirm } : {}),
        onSuccess: (binding.onSuccess ?? []).map((step) => effectOf(step as Step | NavigateWiring)),
      };
    }
  }
  return wiring as unknown as Binding;
}

/**
 * The binder for the app's surfaces: `const { bind } = surfaces<Queries, Commands>(contract)`, once, with the app's
 * generated contract. `bind<ItemsSurface>(({ d, query, local, draft, command, navigate, none }) => ({ data, events }))`
 * binds one surface, `ItemsSurface` from its generated `.surface.gen.ts`: a path filled from a query other than the
 * one its data block names, or kept where it names a query, does not compile.
 */
export function surfaces<Q extends { [N in keyof Q]: QueryContract }, C extends { [N in keyof C]: CommandContract }>(
  contract: ContractEvents,
): { bind: <S extends SurfaceTypes>(spec: (tools: Tools<S["data"], Q, C>) => BindingSpec<S>) => Binding } {
  return { bind: (spec) => bindWith(contract, spec) };
}
