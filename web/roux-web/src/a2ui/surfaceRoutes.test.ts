import { describe, expect, it } from "vitest";
import { routesOf } from "./surfaceRoutes";

const io = (files: Record<string, string>) => ({
  read: (path: string) => files[path],
  list: (dir: string) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)),
});

describe("the routes that render each surface", () => {
  it("reads each route file's path and the surface files it imports", () => {
    const routes = routesOf(
      io({
        "src/routes/_signedIn/clients/$clientId.tsx":
          'import clientSurface from "../../../clients/client.surface.json";\n' +
          'import other from "./local.surface.json";\n' +
          'export const Route = createFileRoute("/_signedIn/clients/$clientId")({});\n',
        "src/routes/_signedIn/clients/-$clientId.test.tsx":
          'import clientSurface from "../../../clients/client.surface.json";\n' +
          'export const Route = createFileRoute("/_signedIn/test")({});\n',
        "src/routes/_signedIn/-helpers.tsx": 'import s from "../../clients/client.surface.json";\n',
        "src/routes/about.tsx": 'export const Route = createFileRoute("/about")({});\n',
        "src/routes/notes.ts": 'import s from "../clients/client.surface.json";\n',
      }),
    );
    expect(Object.fromEntries(routes)).toEqual({
      "src/clients/client.surface.json": [
        { file: "src/routes/_signedIn/clients/$clientId.tsx", path: "/clients/$clientId", params: ["clientId"] },
      ],
      "src/routes/_signedIn/clients/local.surface.json": [
        { file: "src/routes/_signedIn/clients/$clientId.tsx", path: "/clients/$clientId", params: ["clientId"] },
      ],
    });
  });

  it("reads only the files the router reads", () => {
    const route = (path: string, surface: string) =>
      `import s from\n  "./${surface}.surface.json";\nexport const Route = createFileRoute("${path}")({});\n`;
    const routes = routesOf(
      io({
        "src/routes/my-page.tsx": route("/my-page", "kept"),
        "src/routes/page.test.tsx": route("/tested", "tested"),
        "src/routes/-parts/page.tsx": route("/parts", "part"),
        "src/routes/page.ts": route("/plain", "plain"),
      }),
    );
    expect([...routes.keys()]).toEqual(["src/routes/kept.surface.json"]);
  });

  it("reads no route from a file without createFileRoute, and none when there are no routes", () => {
    expect(routesOf(io({ "src/routes/x.tsx": 'import s from "./a.surface.json";\n' })).size).toBe(0);
    expect(routesOf(io({})).size).toBe(0);
    expect(routesOf({ read: () => undefined, list: () => ["src/routes/gone.tsx"] }).size).toBe(0);
  });

  it("shows the root route as /", () => {
    const routes = routesOf(
      io({
        "src/routes/_signedIn/index.tsx":
          'import s from "../../home.surface.json";\nexport const Route = createFileRoute("/_signedIn/")({});\n',
      }),
    );
    expect(routes.get("src/home.surface.json")).toEqual([
      { file: "src/routes/_signedIn/index.tsx", path: "/", params: [] },
    ]);
  });
});
