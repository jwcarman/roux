// The routes that render each surface, read from the app's route files: a route file names its path in
// `createFileRoute("…")` and imports the `*.surface.json` it renders. So a surface's route params can be checked
// against the routes that give them, without building the app.

/** One route that renders a surface: its file, its path as people write it, and its `$params` by name. */
export type RouteOf = { file: string; path: string; params: string[] };

/** What reading the routes needs: a file's text, and every file under a directory. */
export type RoutesIo = { read(path: string): string | undefined; list(dir: string): string[] };

const ROUTES = "src/routes";
const PATH = /createFileRoute\("([^"]*)"\)/;
const SURFACE_IMPORT = /from\s+"([^"]+\.surface\.json)"/g;

/** A route file: a .tsx under src/routes that the router reads (TanStack ignores a file or folder starting with -). */
const isRouteFile = (file: string): boolean =>
  file.endsWith(".tsx") && !file.endsWith(".test.tsx") && !file.split("/").some((part) => part.startsWith("-"));

/** `dir` joined with a relative import, `..` and `.` resolved. */
function resolve(dir: string, relative: string): string {
  const parts = dir.split("/");
  for (const part of relative.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** A route's path without its layouts (`_signedIn`): the path the browser shows. */
function shown(path: string): string {
  const parts = path.split("/").filter((part) => part !== "" && !part.startsWith("_"));
  return `/${parts.join("/")}`;
}

/** Each surface file a route file renders, with the routes that render it, in the route files' order. */
export function routesOf(io: RoutesIo): Map<string, RouteOf[]> {
  const routes = new Map<string, RouteOf[]>();
  for (const file of io.list(ROUTES).filter(isRouteFile)) {
    const text = io.read(file) ?? "";
    const path = PATH.exec(text)?.[1];
    if (path === undefined) continue;
    const params = path
      .split("/")
      .filter((part) => part.startsWith("$"))
      .map((part) => part.slice(1));
    const route: RouteOf = { file, path: shown(path), params };
    const dir = file.slice(0, file.lastIndexOf("/"));
    for (const [, surface] of text.matchAll(SURFACE_IMPORT)) {
      const at = resolve(dir, surface);
      routes.set(at, [...(routes.get(at) ?? []), route]);
    }
  }
  return routes;
}
