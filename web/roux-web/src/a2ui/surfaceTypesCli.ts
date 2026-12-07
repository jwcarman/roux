// The logic of the `roux-surface-types` bin, with its file access passed in so tests can drive it. The bin
// (`bin/roux-surface-types.mjs`) only supplies the real file system and the process's arguments and exit code.
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { rouxCatalog } from "./primitives";
import { paramsOf, sourceOf, type ContractSchemas } from "./surfaceData";
import { SurfaceRefusal, type SurfaceProblem } from "./surfaceProblem";
import { checkProps } from "./surfaceProps";
import { routesOf, type RouteOf } from "./surfaceRoutes";
import { mergeRequirements, requiresOf, type Requirement } from "./surfaceRequires";
import { surfaceTypes, type SurfaceJson } from "./surfaceTypes";

/**
 * The bin's side effects. `read` returns undefined for a file that does not exist; `list` is the path of every file
 * under a directory, at any depth (none when it does not exist).
 */
export interface SurfaceTypesIo {
  read(path: string): string | undefined;
  list(dir: string): string[];
  write(path: string, text: string): void;
  log(line: string): void;
  error(line: string): void;
}

const SURFACE_SUFFIX = ".surface.json";
const SOURCES = "src";
/** The app's contracts, as `go tool roux generate` writes them. */
const CONTRACTS = `${SOURCES}/contract.gen.json`;
const NO_CONTRACTS = `${CONTRACTS} is missing: run go tool roux generate (make generate), which writes it from the contracts.`;

const FLAGS = new Set(["--check", "--json", "--requires"]);

/** One problem in one file, as `--json` reports it: `roux check` folds these into its own report. */
type Finding = SurfaceProblem & { file: string };

/**
 * Writes `<id>.surface.gen.ts` beside each `<id>.surface.json` given, or, given none, beside every one under `src/`
 * at any depth (the shell's `**` reaches one folder unless bash's globstar is on, so the bin finds them itself). With
 * `--check` it writes nothing and reports each generated file that is missing or stale. With `--json` it writes
 * nothing, never compares generated files (a surface being designed has none), and prints every problem in every
 * surface as `{"version": 1, "findings": [...]}`. Returns the exit code: 0, or 1 after printing what to fix.
 */
export function runSurfaceTypes(args: readonly string[], io: SurfaceTypesIo): number {
  const json = args.includes("--json");
  const check = args.includes("--check");
  const named = args.filter((arg) => !FLAGS.has(arg));
  const files =
    named.length > 0
      ? named
      : io
          .list(SOURCES)
          .filter((path) => path.endsWith(SURFACE_SUFFIX))
          .sort((a, b) => a.localeCompare(b, "en"));
  if (args.includes("--requires")) return requiresReport(files, io);
  if (json) return report(findingsIn(files, io), io);
  if (files.length === 0) {
    io.log(`no surfaces under ${SOURCES}/ yet: nothing to type`);
    return 0;
  }
  const contracts = io.read(CONTRACTS);
  if (contracts === undefined) {
    io.error(NO_CONTRACTS);
    return 1;
  }
  let failed = false;
  for (const file of files) {
    try {
      const text = typed(file, JSON.parse(contracts) as ContractSchemas, io);
      failed = !(check ? fresh(file, text, io) : written(file, text, io)) || failed;
    } catch (error) {
      io.error(`${file}: ${(error as Error).message}`);
      failed = true;
    }
  }
  return failed ? 1 : 0;
}

/** Every problem in the files, each surface checked in full; none for an app with no surfaces yet. */
function findingsIn(files: readonly string[], io: SurfaceTypesIo): Finding[] {
  if (files.length === 0) return [];
  const contracts = io.read(CONTRACTS);
  if (contracts === undefined) return [{ file: CONTRACTS, code: "noContracts", message: NO_CONTRACTS }];
  const routes = routesOf(io);
  return files.flatMap((file) => {
    try {
      typed(file, JSON.parse(contracts) as ContractSchemas, io);
      return routeFindings(file, surfaceIn(file, io), routes.get(file) ?? []);
    } catch (error) {
      if (error instanceof SurfaceRefusal) return error.problems.map((problem) => ({ file, ...problem }));
      return [unreadable(file, error as Error)];
    }
  });
}

/** A surface's route params, by name: each `{"param": name}` in its data. */
const declaredParams = (surface: SurfaceJson): string[] =>
  paramsOf(new Map(Object.entries(surface.data ?? {}).map(([key, value]) => [key, sourceOf(value)])));

/**
 * Each route that renders the surface with a `$param` the surface doesn't declare, and each param the surface declares
 * that a route rendering it lacks. A surface no route renders yet (drawn before its route) has neither.
 */
function routeFindings(file: string, surface: SurfaceJson, routes: readonly RouteOf[]): Finding[] {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const declared = declaredParams(surface);
  return routes.flatMap((route) => [
    ...route.params
      .filter((param) => !declared.includes(param))
      .map((param) => ({
        file,
        code: "paramNotDeclared",
        message:
          `the route ${route.path} (${route.file}) has $${param}, which ${name} doesn't declare: add ` +
          `"${param}": {"param": "${param}"} to its data, and pass /${param} to the queries and commands that ` +
          `belong to it.`,
      })),
    ...declared
      .filter((param) => !route.params.includes(param))
      .map((param) => ({
        file,
        code: "paramNotInRoute",
        message:
          `${name} declares the param ${param}, but the route ${route.path} (${route.file}) that renders it has ` +
          `no $${param}: render it on a route with $${param}, or drop the param.`,
      })),
  ]);
}

function report(findings: readonly Finding[], io: SurfaceTypesIo): number {
  io.log(JSON.stringify({ version: 1, findings }, null, 2));
  return findings.length > 0 ? 1 : 0;
}

/**
 * `--requires`: every surface's problems on its own terms, and what the surfaces require of the contracts, merged;
 * read without the contracts, so a feature's surfaces can be checked before its contract exists. A query read as a
 * page in one file and as one record in another is a finding in each, and requires nothing.
 */
function requiresReport(files: readonly string[], io: SurfaceTypesIo): number {
  const findings: Finding[] = [];
  const requires: Requirement[] = [];
  const surfaces: { file: string; params: string[]; routes: string[] }[] = [];
  const routes = routesOf(io);
  for (const file of files) {
    try {
      const surface = surfaceIn(file, io);
      const own = requiresOf(surface, rouxCatalog.document as unknown as CatalogDocument, checkProps(surface));
      findings.push(...own.problems.map((problem) => ({ file, ...problem })));
      const rendering = routes.get(file) ?? [];
      findings.push(...routeFindings(file, surface, rendering));
      const params = declaredParams(surface);
      if (params.length > 0) surfaces.push({ file, params, routes: rendering.map(({ path }) => path) });
      requires.push(...own.requires.map((requirement) => ({ ...requirement, files: [file] })));
    } catch (error) {
      findings.push(unreadable(file, error as Error));
    }
  }
  const merged = mergeRequirements(requires);
  const twoWays = merged.filter(
    ({ kind, name }) => kind === "query" && merged.some((other) => other.kind === "lookup" && other.name === name),
  );
  for (const page of twoWays) {
    const record = merged.find(({ kind, name }) => kind === "lookup" && name === page.name) as Requirement;
    const message =
      `${page.files[0]} reads the ${page.name} query as a page and ${record.files[0]} as one record: ` +
      "read it one way, or name another query.";
    const files = [...page.files, ...record.files].sort((a, b) => a.localeCompare(b));
    findings.push(...files.map((file) => ({ file, code: "readTwoWays", message })));
  }
  const kept = merged.filter(
    ({ kind, name }) => (kind !== "query" && kind !== "lookup") || !twoWays.some((page) => page.name === name),
  );
  io.log(
    JSON.stringify({ version: 1, findings, requires: kept, ...(surfaces.length > 0 ? { surfaces } : {}) }, null, 2),
  );
  return findings.length > 0 ? 1 : 0;
}

/** A file that could not be read as a surface, as a finding: not JSON, or not a surface file. */
function unreadable(file: string, error: Error): Finding {
  return { file, code: error instanceof SyntaxError ? "notJson" : "notASurface", message: error.message };
}

/** The surface in a file; throws when the file is not a surface file, is missing, or is not JSON. */
function surfaceIn(file: string, io: SurfaceTypesIo): SurfaceJson {
  if (!file.endsWith(SURFACE_SUFFIX)) throw new Error("not a surface file; name it <id>.surface.json.");
  const source = io.read(file);
  if (source === undefined) {
    throw new Error(
      file.includes("*")
        ? "matched no file. Drop the pattern: with no files, roux-surface-types finds every surface under src/ " +
            "itself (roux-surface-types --check)."
        : "file not found.",
    );
  }
  return JSON.parse(source) as SurfaceJson;
}

/** The surface's generated file; throws when it cannot be typed, a SurfaceRefusal naming every problem. */
function typed(file: string, contracts: ContractSchemas, io: SurfaceTypesIo): string {
  const surface = surfaceIn(file, io);
  return surfaceTypes(surface, rouxCatalog.document as unknown as CatalogDocument, contracts, checkProps(surface));
}

const generatedOf = (file: string) => `${file.slice(0, -SURFACE_SUFFIX.length)}.surface.gen.ts`;

function written(file: string, text: string, io: SurfaceTypesIo): boolean {
  io.write(generatedOf(file), text);
  io.log(`wrote ${generatedOf(file)}`);
  return true;
}

/** False, saying so, when the generated file is missing or not what the surface generates. */
function fresh(file: string, text: string, io: SurfaceTypesIo): boolean {
  if (io.read(generatedOf(file)) === text) return true;
  io.error(`${generatedOf(file)} is stale; run roux-surface-types ${file}`);
  return false;
}
