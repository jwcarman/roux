// A surface drawn from its A2UI JSON and made live by its binding: queries fill its paths, its events run commands or
// go to other pages.
// Nothing in here knows any one surface.
import { A2uiSurface } from "@a2ui/react";
import { CommandSuccesses, CommandSuccessesContext, DialogOpensContext } from "./components/dialog";
import { DataModel, MessageProcessor, type ActionPayload } from "@a2ui/web_core";
import { Button, Skeleton, Stack, useChakraContext } from "@chakra-ui/react";
import { A2uiChakraProvider, A2uiFormProvider } from "@jwcarman/a2ui-chakra";
import { keepPreviousData, useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { z } from "zod";
import { CATALOG_ID, type SurfaceJson } from "../a2ui";
import { rangeOf, validDate, type CalendarViewName } from "../calendar/range";
import { organization, today } from "../organization/organization";
import { fieldRules } from "../form/rules";
import { ApiError, getJson, isSessionLost, sendJson } from "../api/client";
import { refusalToast } from "../api/serverAction";
import { useConfirm } from "../feedback/ConfirmProvider";
import { ErrorMessage } from "../feedback/ErrorMessage";
import { notify } from "../feedback/notify";
import { fetchRange } from "./allPages";
import { argsOfSource, PAGE_ARGS, sourceOf } from "../a2ui/surfaceData";
import { wiringOf, type Arg, type Binding, type CommandWiring, type Port, type UrlPath, type Wiring } from "./bind";
import { surfaceComponents } from "./components";
import { copyOf, draftPlans, draftsOfDialogs } from "./drafts";
import { checkForms, fieldsOfSubmits } from "./forms";
import { asText, formRulesOf, type FormRules } from "./formRules";

type Write = (path: string, value: unknown) => void;

/** A surface's model (what A2uiSurface renders), reads and writes of its data, and its first values. */
type Search = Record<string, unknown>;

/**
 * A url path's value in `search`: its parameter as text (the router reads `?n=3` as a number and `?b=true` as a
 * boolean), or undefined when the URL has none, or holds an object, which is no path's text.
 */
function fromSearch(search: Search, param: string): string | undefined {
  const value = search[param];
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

/** The first values: the binding's, with each url path's from the URL where it has one. */
function initialOf(wiring: Wiring, search: Search, params: Params): Record<string, unknown> {
  const initial = { ...wiring.initial };
  for (const url of wiring.urls) initial[url.path.slice(1)] = fromSearch(search, url.param) ?? url.initial;
  for (const param of wiring.params) initial[param.path.slice(1)] = params[param.param];
  return initial;
}

function start(surface: SurfaceJson, wiring: Wiring, search: Search, params: Params) {
  const processor = new MessageProcessor([surfaceComponents]);
  processor.processMessages([
    { version: "1.0", createSurface: { surfaceId: surface.id, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: surface.id, components: surface.components } },
    { version: "1.0", updateDataModel: { surfaceId: surface.id, value: initialOf(wiring, search, params) } },
  ]);
  // createSurface above made it: processMessages throws rather than leave it out.
  const surfaces = processor.model.surfacesMap;
  const model = surfaces.get(surface.id) as NonNullable<ReturnType<typeof surfaces.get>>;
  const write: Write = (path, value) =>
    processor.processMessages([{ version: "1.0", updateDataModel: { surfaceId: surface.id, path, value } }]);
  // A Calendar's query must never run over an unset range: its first range is written before any query reads it.
  for (const calendar of calendarsOf(surface)) {
    const read = (prop: unknown): unknown => {
      const path = pathOf(prop);
      return path === undefined ? prop : model.dataModel.get<unknown>(path);
    };
    const views = calendar.views as CalendarViewName[];
    const view = read(calendar.view) as CalendarViewName;
    const shown = views.includes(view) ? view : views[0];
    const { from, to } = rangeOf(shown, validDate(read(calendar.date), today()));
    write(pathOf(calendar.from) as string, from);
    write(pathOf(calendar.to) as string, to);
  }
  return {
    model,
    read: (path: string): unknown => model.dataModel.get(path),
    write,
    first: new DataModel(wiring.initial),
  };
}

const isPath = (arg: Arg): arg is { path: string } => "path" in arg;

/** The paths a table writes, each read by its query's arg of the same name: else its pager or headers do nothing. */
const PAGING = ["pageIndex", "sortBy", "sortDirection"] as const;

/**
 * Throws, naming the fix, when a DataTable's paging can't reach the server: its rows are not a query's answer, or the
 * query doesn't read a path the table writes. Without this, Next page and the sortable headers would do nothing.
 */
function checkPaging(surface: SurfaceJson, wiring: Wiring): void {
  for (const component of surface.components) {
    if (component.component !== "DataTable") continue;
    const rows = pathOf(component.rows);
    const port = wiring.ports.find((p) => p.path === rows);
    if (port === undefined) {
      throw new Error(
        `${component.id}'s rows are not a query's answer, so its pages can't be fetched: bind them to a path and fill ` +
          `it with query(...) in the binding.`,
      );
    }
    for (const name of PAGING) checkPagingPath(component, port, name);
  }
}

/** Throws, naming the fix, when the table's `name` (one of PAGING) isn't a path its port's query reads. */
function checkPagingPath(
  component: SurfaceJson["components"][number],
  port: Wiring["ports"][number],
  name: (typeof PAGING)[number],
): void {
  const what = name === "pageIndex" ? "pager" : "sortable headers";
  const path = pathOf(component[name]);
  if (path === undefined) {
    throw new Error(
      `${component.id}'s ${name} is not a path, so its ${what} would do nothing: bind it, e.g. ` +
        `"${name}": {"@path": "${port.path}Args/${name}"}, and pass that path to query("${port.query}", ...).`,
    );
  }
  const arg = port.args[name];
  if (!(arg !== undefined && isPath(arg) && arg.path === path)) {
    throw new Error(
      `${component.id} writes ${name} to ${path}, but the ${port.query} query doesn't read it, so the table's ` +
        `${what} would do nothing: pass ${name}: d${path.replaceAll("/", ".")} to query("${port.query}", ...) in the binding.`,
    );
  }
}

const calendarsOf = (surface: SurfaceJson) =>
  surface.components.filter((component) => component.component === "Calendar");

/** The ports whose answers fill a Calendar's rows: fetched whole, every page, since a calendar has no pager. */
const calendarPorts = (surface: SurfaceJson): Set<string> =>
  new Set(calendarsOf(surface).map((calendar) => pathOf(calendar.rows) as string));

/**
 * Throws, naming the fix, when a Calendar can't work: its rows are not a query's answer, its query doesn't read the
 * from and to it writes, or it offers a switch (two views or layouts) with no path to write the choice to.
 */
function checkCalendars(surface: SurfaceJson, wiring: Wiring): void {
  for (const calendar of calendarsOf(surface)) {
    const port = wiring.ports.find((p) => p.path === pathOf(calendar.rows));
    if (port === undefined) {
      throw new Error(
        `${calendar.id}'s rows are not a query's answer, so its range can't be fetched: bind them to a path and fill ` +
          `it with query(...) in the binding.`,
      );
    }
    for (const name of ["from", "to"] as const) {
      // The generator refuses a Calendar whose from or to is not bound: each is a path here.
      const path = pathOf(calendar[name]) as string;
      const arg = port.args[name];
      if (!(arg !== undefined && isPath(arg) && arg.path === path)) {
        throw new Error(
          `${calendar.id} writes ${name} to ${path}, but the ${port.query} query doesn't read it, so the calendar ` +
            `would show the wrong days: pass ${name}: d${path.replaceAll("/", ".")} to query("${port.query}", ...) in the binding.`,
        );
      }
    }
    for (const [list, name] of [
      ["views", "view"],
      ["layouts", "layout"],
    ] as const) {
      const offered = calendar[list] as unknown[] | undefined;
      if (offered !== undefined && offered.length > 1 && pathOf(calendar[name]) === undefined) {
        throw new Error(
          `${calendar.id} offers ${offered.length} ${list}, but its ${name} is not a path, so its switch would do ` +
            `nothing: bind it, e.g. "${name}": {"@path": "/${name}"}.`,
        );
      }
    }
  }
}

/** A prop's bound path, or undefined for a value: the A2UI SDK has checked that a binding's path is a string. */
const pathOf = (value: unknown): string | undefined => (value as { "@path"?: string } | null | undefined)?.["@path"];
/** The page's route params, by name: `{ estimateId: "..." }` on `/estimates/$estimateId`. */
type Params = Record<string, string | undefined>;
const NO_PARAMS: Params = {};

const argOf = (arg: Arg, read: (path: string) => unknown): unknown => (isPath(arg) ? read(arg.path) : arg.value);
const argsOf = (port: Port, read: (path: string) => unknown) =>
  Object.fromEntries(Object.entries(port.args).map(([name, arg]) => [name, argOf(arg, read)]));

/** Throws, naming the fix, when the surface reads a route param the page's route doesn't have. */
function checkParams(wiring: Wiring, params: Params): void {
  for (const { param } of wiring.params) {
    if (params[param] === undefined) {
      throw new Error(
        `The surface reads the route's $${param}, but this page's route has none: render the surface on a route ` +
          `whose path has $${param} (as /things/$${param}), or drop the param from its data.`,
      );
    }
  }
}

/** `d.draft.phone` for `/draft/phone`: a path as a binding writes it. */
const refOf = (path: string): string => `d${path.replaceAll("/", ".")}`;

/**
 * Throws, naming the fix, when a binding's query args are not what the surface's data declares: each declared arg
 * must read its declared path, and every other arg must be a page's (a table's paging, search). A key the data block
 * names as no query is not checked here (checkData refuses a bound one).
 */
function checkArgs(surface: SurfaceJson, wiring: Wiring): void {
  const data: Record<string, unknown> = surface.data;
  for (const port of [...wiring.ports, ...wiring.drafts]) {
    const key = port.path.slice(1);
    const own = sourceOf(data[key]);
    // A draft's args are its record's query's, under the key the draft copies.
    const named = own !== undefined && "draft" in own ? own.draft : key;
    const source = sourceOf(data[named]);
    if (source === undefined || !("query" in source)) continue;
    const declared = argsOfSource(source);
    for (const [arg, path] of Object.entries(declared)) {
      const given = port.args[arg] as Arg | undefined;
      if (given !== undefined && isPath(given) && given.path === path) continue;
      const read = given === undefined ? "is not passed" : isPath(given) ? `reads ${given.path}` : "is a written value";
      throw new Error(
        `The ${port.query} query's arg "${arg}" ${read}, but the surface's data declares ${path} for it: pass ` +
          `${arg}: ${refOf(path)} in the binding's query("${port.query}", ...).`,
      );
    }
    for (const arg of Object.keys(port.args)) {
      if (arg in declared || PAGE_ARGS.includes(arg)) continue;
      throw new Error(
        `The binding passes the arg "${arg}" to the ${port.query} query under "${named}", which the surface's data ` +
          `doesn't declare: declare it there ("${named}": {"query": "${port.query}", "args": {"${arg}": "/<path>"}}), ` +
          `or drop it from the binding.`,
      );
    }
  }
}

const argPaths = (port: Port): string[] =>
  Object.values(port.args)
    .filter(isPath)
    .map((arg) => arg.path);

/** The queries that depend on what `command` emits: marked stale, and those on screen refetched and waited for. */
async function refetchAfter(command: string, wiring: Wiring, client: QueryClient): Promise<void> {
  const emitted = wiring.contract.commands[command].emits;
  const stale = Object.entries(wiring.contract.queries)
    .filter(([, query]) => query.dependsOn.some((event) => emitted.includes(event)))
    .map(([name]) => name);
  await Promise.all(stale.map((name) => client.invalidateQueries({ queryKey: ["queries", name] })));
}

/** Writes a query's answer to its path once it comes; a path keeps its last answer while the next loads or fails. */
function Answer({ data, path, write }: Readonly<{ data: unknown; path: string; write: Write }>) {
  useEffect(() => {
    if (data !== undefined) write(path, data);
  }, [data, path, write]);
  return null;
}

/** `held` (the value as a page's field holds it) as `rule` reads it, or `value` as it is when the rule refuses it. */
function readBy(rule: z.core.$ZodType, held: unknown, value: unknown): unknown {
  const read = z.safeParse(rule, held);
  return read.success ? read.data : value;
}

/** The input a problem's field names: its first segment (`assigneeIds` for `assigneeIds.0`). */
const inputOf = (field: string): string => field.split(".")[0];

/** A 410: an emailed link that no longer works (revoked, or its record no longer stands). Asking again won't help. */
const gone = (error: Error): boolean => error instanceof ApiError && error.status === 410;

/**
 * Renders `surface` (its JSON, as drawn) live: `binding` (from `bind`) fills its paths from queries, and each event runs
 * a command or goes to another page. It renders inside the app's router. A skeleton shows until every query's first answer; a failed query shows an inline error with Retry,
 * or, for an emailed link that no longer works (a 410), the server's message with no Retry.
 */
export function Surface({ surface, binding }: Readonly<{ surface: SurfaceJson; binding: Binding }>) {
  // Outside a router (a test of the surface alone) the page has no route, so no params.
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | null;
  return router ? (
    <Routed surface={surface} binding={binding} />
  ) : (
    <Live surface={surface} binding={binding} params={NO_PARAMS} />
  );
}

function Routed({ surface, binding }: Readonly<{ surface: SurfaceJson; binding: Binding }>) {
  // The page's params: the deepest match's, which hold every $param of the location, wherever the surface is drawn.
  const params = useRouterState({ select: (state): Params => state.matches[state.matches.length - 1].params });
  return <Live surface={surface} binding={binding} params={params} />;
}

function Live({
  surface,
  binding,
  params: routeParams,
}: Readonly<{ surface: SurfaceJson; binding: Binding; params: Params }>) {
  const wiring = wiringOf(binding);
  const client = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  // Read once, when the surface starts: a surface outside a router (a test of its own) keeps nothing in the URL.
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | undefined;
  const [startSearch] = useState<Search>(() => (router?.state.location.search ?? {}) as Search);
  const [startParams] = useState(routeParams);
  const live = useMemo(() => {
    checkArgs(surface, wiring);
    checkPaging(surface, wiring);
    checkCalendars(surface, wiring);
    checkForms(surface, wiring);
    const drafts = draftPlans(wiring);
    return {
      ...start(surface, wiring, startSearch, startParams),
      rules: formRulesOf(surface, wiring),
      submits: fieldsOfSubmits(surface),
      drafts,
      dialogDrafts: draftsOfDialogs(surface, drafts),
    };
  }, [surface, wiring, startSearch, startParams]);
  // Each render: a route that changes to one without the param is refused as a first render is.
  checkParams(wiring, routeParams);
  const { model, read, write, first, rules, submits, drafts } = live;
  // Each draft's record, as its query last answered it.
  const [records] = useState(() => new Map<string, unknown>());
  const copy = (draft: Port, record: unknown): void => write(draft.path, copyOf(record));
  // A draft is copied from its record when the record first comes; later answers leave what is typed alone.
  const [onRecord] = useState(() => (path: string, record: unknown) => {
    records.set(path, record);
    if (live.read(path) === undefined) live.write(path, copyOf(record));
  });
  // A Dialog whose Form edits a draft opens on a fresh copy of its record: an edit cancelled before is gone.
  const [dialogOpens] = useState(() => ({
    opened: (dialogId: string) =>
      live.dialogDrafts.get(dialogId)?.forEach((draft) => copy(draft, records.get(draft.path))),
  }));

  // A route param's path holds the route's value: a new route's is written, and anything else written there (a
  // field bound to it) is put back, so a query or a command never reads another.
  const params = useRef(routeParams);
  params.current = routeParams;
  const paramValues = wiring.params.map(({ param }) => routeParams[param]).join("\u0000");
  useEffect(() => {
    for (const { path, param } of wiring.params) {
      if (live.read(path) !== params.current[param]) live.write(path, params.current[param]);
    }
  }, [live, wiring, paramValues]);
  useEffect(() => {
    const subscriptions = wiring.params.map(({ path, param }) =>
      // Written back after the change settles: a write inside the model's own notification is not seen.
      live.model.dataModel.subscribe(path, () => {
        queueMicrotask(() => {
          if (live.read(path) !== params.current[param]) live.write(path, params.current[param]);
        });
      }),
    );
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }, [live, wiring]);

  // A query's args are read from the paths they name, and it refetches when one changes. When any of them other than
  // the page changes, the page goes back to 0: page 3 of the old filter is not a page of the new one.
  const [, redraw] = useReducer(() => ({}), {});
  useEffect(() => {
    const subscriptions = [...wiring.ports, ...wiring.drafts].flatMap((port) =>
      argPaths(port).map((path) =>
        live.model.dataModel.subscribe(path, () => {
          const page = port.args.pageIndex;
          if (page !== undefined && isPath(page) && page.path !== path) live.write(page.path, 0);
          redraw();
        }),
      ),
    );
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }, [live, wiring]);

  const whole = calendarPorts(surface);
  // Every query the surface asks: its paths', and its drafts' records. A path and a draft of the same record ask once:
  // each path reads the one answer for its query and args.
  const queried = [...wiring.ports, ...wiring.drafts];
  const asked = queried.map((port) => ({ port, params: argsOf(port, read) }));
  const keyOf = ({ port, params }: (typeof asked)[number]) => JSON.stringify([port.query, params]);
  const distinct = [...new Map(asked.map((ask) => [keyOf(ask), ask])).values()];
  const answers = useQueries({
    queries: distinct.map(({ port, params }) => ({
      queryKey: ["queries", port.query, params],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        whole.has(port.path)
          ? fetchRange(port.query, params, signal)
          : getJson<unknown>(`queries/${port.query}`, { params, signal }),
      placeholderData: keepPreviousData,
    })),
  });
  const results = asked.map((ask) => answers[distinct.findIndex((other) => keyOf(other) === keyOf(ask))]);

  // Events run commands: one in flight per event; one Idempotency-Key per attempt, reused on a retry, renewed after
  // a success.
  const keys = useRef(new Map<string, string>());
  const [successes] = useState(() => new CommandSuccesses());
  const busy = useRef(new Set<string>());
  const onAction = (action: ActionPayload) => {
    const event = wiring.events[action.name];
    if (event === undefined) {
      notify.error(`"${action.name}" is not bound to a command yet`);
      return;
    }
    if ("navigate" in event) {
      void navigate({ to: event.navigate });
      return;
    }
    if (busy.current.has(action.name)) return;
    busy.current.add(action.name);
    void run(action, event).finally(() => busy.current.delete(action.name));
  };
  useEffect(() => {
    const subscription = model.onAction.subscribe(onAction);
    return () => subscription.unsubscribe();
  });

  /** The query's latest answer for the path it fills, from the query cache. */
  const answerOf = (path: string): unknown => {
    const port = queried.find((p) => p.path === path) as Port;
    return client.getQueryData(["queries", port.query, argsOf(port, read)]);
  };

  async function run(action: ActionPayload, event: CommandWiring) {
    const { shape } = wiring.contract.commands[event.command].input;
    // The fields of the Form that sent it (input → path); none for a Button outside a Form.
    const fields = submits.get(action.name) ?? new Map<string, string>();
    // A Form's fields are checked first: a field breaking its rule shows its message and nothing is sent.
    const broken = rules.brokenOf(fields.values(), read);
    if (Object.keys(broken).length > 0) {
      rules.setErrors(broken);
      return;
    }
    // Each entry as its input's rule reads it (text trimmed, an optional blank as null, an amount's text as money),
    // from the value as a page's field would hold it. One the rule refuses (the fields were checked, so not a
    // field's) goes as it is, for the server to answer.
    const context = Object.fromEntries(
      Object.entries(action.context).map(([key, value]) => [
        key,
        key in shape ? readBy(shape[key], asText(fieldRules.get(shape[key])?.kind, value), value) : value,
      ]),
    );
    // A build that throws is the binding's mistake, not the server's refusal: it says so, naming the event.
    let input: unknown;
    try {
      input = event.build(context);
    } catch (error) {
      notify.error(`"${action.name}": its build threw: ${String(error)}`);
      return;
    }
    // Asked after the fields pass and the input is built, so a refusal never waits behind the question.
    if (event.confirm && !(await confirm(event.confirm))) return;
    // The last submit's messages go as this one starts, so the same message again shows again.
    rules.setErrors({});
    const key = keys.current.get(action.name) ?? crypto.randomUUID();
    keys.current.set(action.name, key);
    let answer: { result: unknown };
    try {
      answer = await sendJson<{ result: unknown }>("POST", `commands/${event.command}`, input, {
        headers: { "Idempotency-Key": key },
      });
    } catch (error) {
      showRefusal(error, fields, rules);
      return;
    }
    keys.current.delete(action.name);
    await refetchAfter(event.command, wiring, client);
    successes.succeeded(action.sourceComponentId);
    await inOrder(event.onSuccess, (step) => {
      if ("reset" in step) {
        const draft = drafts.get(step.reset);
        if (draft === undefined) write(step.reset, first.get(step.reset));
        // The record as the command left it: the refetched answer, which its path is given only on the next render.
        else copy(draft, answerOf(draft.path));
      } else if ("set" in step) write(step.set, step.value);
      else if ("toast" in step) notify.success(step.toast);
      // The route and params were checked against the app's routes when the binding was compiled.
      else return navigate({ to: step.navigate, params: step.params?.(answer.result) } as never);
    });
  }

  const ready = results.every((result, i) => result.data !== undefined || read(queried[i].path) !== undefined);
  const failure = results
    .map((result) => result.error)
    .find((error): error is Error => error !== null && !isSessionLost(error));
  return (
    <Stack gap="4">
      {results.map((result, i) => (
        <Answer
          key={queried[i].path}
          data={result.data}
          path={queried[i].path}
          write={drafts.has(queried[i].path) ? onRecord : write}
        />
      ))}
      {wiring.urls.length > 0 && <UrlSync urls={wiring.urls} live={live} />}
      {failure && gone(failure) && <ErrorMessage title="This link no longer works">{failure.message}</ErrorMessage>}
      {failure && !gone(failure) && (
        <Stack gap="2" align="start">
          <ErrorMessage title="Could not load this">{failure.message}</ErrorMessage>
          <Button
            size="sm"
            onClick={() => results.filter((result) => result.isError).forEach((result) => void result.refetch())}
          >
            Retry
          </Button>
        </Stack>
      )}
      {ready ? (
        <SurfaceProviders rules={rules}>
          <CommandSuccessesContext.Provider value={successes}>
            <DialogOpensContext.Provider value={dialogOpens}>
              <A2uiSurface surface={model} />
            </DialogOpensContext.Provider>
          </CommandSuccessesContext.Provider>
        </SurfaceProviders>
      ) : (
        !failure && <Loading />
      )}
    </Stack>
  );
}

/**
 * Shows a command's refusal. A field problem shows under the field its submit sends as that input (its first segment,
 * for a list's item); any other refusal is roux's error toast, and a problem no field feeds is a line of it
 * ("version: ..."), so nothing the server said goes unseen.
 */
/** Runs each step after the one before it has finished: a step that navigates is done before the next begins. */
async function inOrder<T>(steps: readonly T[], run: (step: T) => unknown): Promise<void> {
  const [step, ...rest] = steps;
  if (step === undefined) return;
  await run(step);
  await inOrder(rest, run);
}

function showRefusal(error: unknown, fields: Map<string, string>, rules: FormRules): void {
  const problems = error instanceof ApiError ? (error.problem.errors ?? []) : [];
  const placed: Record<string, string> = {};
  for (const [input, path] of fields) {
    const said = problems.find((problem) => inputOf(problem.field) === input);
    if (said) placed[path] = said.message;
  }
  rules.setErrors(placed);
  const unplaced = problems.filter((problem) => !fields.has(inputOf(problem.field)));
  if (problems.length === 0) {
    refusalToast(error, "Could not save");
  } else if (unplaced.length > 0) {
    const { problem } = error as ApiError;
    const lines = unplaced.map(({ field, message }) => `${field}: ${message}`);
    notify.problem({ ...problem, detail: [problem.detail, ...lines].join("\n") }, "Could not save");
  }
}

/**
 * Keeps each url path and its search parameter in step: a change to the path goes into the URL as a new history entry
 * (at its first value, the parameter is left out), and a change to the URL (Back, a link) goes into the path.
 */
function UrlSync({ urls, live }: Readonly<{ urls: UrlPath[]; live: ReturnType<typeof start> }>) {
  const navigate = useNavigate();
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  // The page the surface is on: once the router has moved elsewhere (a link away, before this page unmounts), the
  // URL's parameters are another page's and the paths are left as they are.
  const [page] = useState(location.pathname);
  const here = location.pathname === page;
  const search = location.search as Search;

  useEffect(() => {
    if (!here) return;
    // A path already at the URL's value is left alone: the data model ignores a write of the same value.
    for (const url of urls) live.write(url.path, fromSearch(search, url.param) ?? url.initial);
  }, [here, search, urls, live]);

  useEffect(() => {
    const subscriptions = urls.map((url) =>
      live.model.dataModel.subscribe(url.path, (value) => {
        // The latest location, not the last one loaded: two paths written in one click each see the other's change.
        const latest = router.latestLocation;
        if (latest.pathname !== page) return;
        const current = latest.search as Search;
        // At its first value the parameter is left out (the router drops an undefined one from the URL).
        const wanted = value === url.initial ? undefined : String(value);
        // A change that came from the URL (Back, a link) is there already: navigating to it would load the route again.
        if (fromSearch(current, url.param) === wanted) return;
        void navigate({ search: { ...current, [url.param]: wanted } as never });
      }),
    );
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }, [urls, live, navigate, router, page]);
  return null;
}

/**
 * What a2ui-chakra's components read: the app's theme, the organization's locale, time zone and currency, and each
 * field's rules and server error by its path.
 */
export function SurfaceProviders({ rules, children }: Readonly<{ rules: FormRules; children: ReactNode }>) {
  const system = useChakraContext();
  const errors = useSyncExternalStore(rules.subscribe, rules.errorsNow);
  const { locale, timeZone, currency } = organization();
  return (
    <A2uiChakraProvider system={system} locale={locale} timeZone={timeZone} currency={currency ?? "USD"}>
      <A2uiFormProvider rulesFor={rules.rulesFor} errors={errors} clearError={rules.clearError}>
        {children}
      </A2uiFormProvider>
    </A2uiChakraProvider>
  );
}

function Loading() {
  return (
    <Stack gap="3" role="status" aria-label="Loading">
      <Skeleton height="8" width="40%" />
      <Skeleton height="24" />
      <Skeleton height="24" />
    </Stack>
  );
}
