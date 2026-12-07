// The logic of the `roux-surface-types` bin, with its file access passed in so tests can drive it. The bin
// (`bin/roux-surface-types.mjs`) only supplies the real file system and the process's arguments and exit code.
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { rouxCatalog } from "./primitives";
import type { ContractSchemas } from "./surfaceData";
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

/**
 * Writes `<id>.surface.gen.ts` beside each `<id>.surface.json` given, or, given none, beside every one under `src/`
 * at any depth (the shell's `**` reaches one folder unless bash's globstar is on, so the bin finds them itself). With
 * `--check` it writes nothing and reports each generated file that is missing or stale. Returns the exit code: 0, or
 * 1 after printing what to fix.
 */
export function runSurfaceTypes(args: readonly string[], io: SurfaceTypesIo): number {
  const check = args.includes("--check");
  const named = args.filter((arg) => arg !== "--check");
  const files =
    named.length > 0
      ? named
      : io
          .list(SOURCES)
          .filter((path) => path.endsWith(SURFACE_SUFFIX))
          .sort((a, b) => a.localeCompare(b, "en"));
  if (files.length === 0) {
    io.log(`no surfaces under ${SOURCES}/ yet: nothing to type`);
    return 0;
  }
  const contracts = io.read(CONTRACTS);
  if (contracts === undefined) {
    io.error(`${CONTRACTS} is missing: run go tool roux generate (make generate), which writes it from the contracts.`);
    return 1;
  }
  let failed = false;
  for (const file of files) {
    try {
      failed = !generate(file, check, JSON.parse(contracts) as ContractSchemas, io) || failed;
    } catch (error) {
      io.error(`${file}: ${(error as Error).message}`);
      failed = true;
    }
  }
  return failed ? 1 : 0;
}

/** Returns false when `--check` finds the file stale; throws when the surface cannot be typed. */
function generate(file: string, check: boolean, contracts: ContractSchemas, io: SurfaceTypesIo): boolean {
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
  const generated = `${file.slice(0, -SURFACE_SUFFIX.length)}.surface.gen.ts`;
  const surface = JSON.parse(source) as SurfaceJson;
  checkProps(surface);
  const text = surfaceTypes(surface, rouxCatalog.document as unknown as CatalogDocument, contracts);
  if (check) {
    if (io.read(generated) === text) return true;
    io.error(`${generated} is stale; run roux-surface-types ${file}`);
    return false;
  }
  io.write(generated, text);
  io.log(`wrote ${generated}`);
  return true;
}

/**
 * Throws, naming the component, when one of its props is not what the catalog allows (a word outside a prop's set,
 * a value of the wrong kind): the page checks each component with the same schema and would refuse to draw.
 */
function checkProps(surface: SurfaceJson): void {
  const apis = new Map<string, { safeParse(value: unknown): SafeParse }>(
    rouxCatalog.definition.collections.flatMap((collection) =>
      collection.apis.map((api) => [api.name, api.schema as { safeParse(value: unknown): SafeParse }] as const),
    ),
  );
  for (const component of surface.components) {
    // A component's schema is its props: the id and the component name are the surface's, not the component's.
    const props = Object.fromEntries(Object.entries(component).filter(([key]) => key !== "id" && key !== "component"));
    const read = apis.get(component.component)?.safeParse(props);
    if (read !== undefined && !read.success) {
      const said = read.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
      throw new Error(`${component.id} (${component.component}) is not what the catalog allows: ${said}`);
    }
  }
}

type SafeParse =
  { success: true } | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } };
