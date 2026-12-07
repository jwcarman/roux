// The logic of the `roux-surface-types` bin, with its file access passed in so tests can drive it. The bin
// (`bin/roux-surface-types.mjs`) only supplies the real file system and the process's arguments and exit code.
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { rouxCatalog } from "./primitives";
import type { ContractSchemas } from "./surfaceData";
import { SurfaceRefusal, type SurfaceProblem } from "./surfaceProblem";
import { checkProps } from "./surfaceProps";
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
  const named = args.filter((arg) => arg !== "--check" && arg !== "--json");
  const files =
    named.length > 0
      ? named
      : io
          .list(SOURCES)
          .filter((path) => path.endsWith(SURFACE_SUFFIX))
          .sort((a, b) => a.localeCompare(b, "en"));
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
  return files.flatMap((file) => {
    try {
      typed(file, JSON.parse(contracts) as ContractSchemas, io);
      return [];
    } catch (error) {
      if (error instanceof SurfaceRefusal) return error.problems.map((problem) => ({ file, ...problem }));
      const code = error instanceof SyntaxError ? "notJson" : "notASurface";
      return [{ file, code, message: (error as Error).message }];
    }
  });
}

function report(findings: readonly Finding[], io: SurfaceTypesIo): number {
  io.log(JSON.stringify({ version: 1, findings }, null, 2));
  return findings.length > 0 ? 1 : 0;
}

/** The surface's generated file; throws when it cannot be typed, a SurfaceRefusal naming every problem. */
function typed(file: string, contracts: ContractSchemas, io: SurfaceTypesIo): string {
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
  const surface = JSON.parse(source) as SurfaceJson;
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
