import { realpathSync } from "node:fs";
import { defineConfig, type Plugin } from "vitest/config";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";

// The Go server serves the built app (embedded with `make build`); in development (`make dev`) Vite
// serves it at http://localhost:5173, the one address people use, and passes the API, roux's own
// endpoints under /api/roux among it, through to the server on :8080. It leaves Host and Origin as the
// browser sent them, which passkeys need: the server is started with PUBLIC_URL set to this address.
const backend = "http://localhost:8080";

// In `make dev` the page is the server's shell: roux fills in index.html (the app's name, the owner's
// theme, the organization), as a deployment does, so the page Vite serves is the page users get.
// `make dev` runs the server with FRONTEND_DIR=frontend for it. Vite then adds its own scripts.
function serverShell(): Plugin {
  return {
    name: "server-shell",
    apply: "serve",
    transformIndexHtml: {
      order: "pre",
      async handler() {
        const shell = await fetch(`${backend}/`, { headers: { accept: "text/html" } }).catch(() => undefined);
        if (!shell?.ok) {
          throw new Error(
            `The server at ${backend} is not answering (make dev's air may still be building it, or a Go build failed: see the terminal). Reload once it is up.`,
          );
        }
        return shell.text();
      },
    },
  };
}

// A rebuilt roux-web reaches the open page without a restart, in two parts.
// - Vite marks every import carrying its ?v= version as immutable for a year, and roux-web's files
//   carry one, so a browser would keep serving a rebuilt roux-web's old files until a hard reload.
//   roux-web's files are sent with no-cache instead: the browser asks each time and is told
//   "unchanged" or gets the new file.
// - Vite keeps each file it has transformed in memory and does not watch node_modules, so it would
//   go on serving the old transform. roux-web's dist (its real path, where `npm run build` writes) is
//   watched; on a change Vite forgets every roux-web file and reloads the page, once the build has
//   settled.
// Only `make dev` is affected; a build's files are hashed.
function freshRouxWeb(): Plugin {
  return {
    name: "fresh-roux-web",
    apply: "serve",
    configureServer(server) {
      const dist = `${realpathSync("node_modules/@jwcarman/roux-web")}/dist`;
      server.watcher.add(dist);
      let settling: ReturnType<typeof setTimeout> | undefined;
      server.watcher.on("all", (_event, file) => {
        if (!file.startsWith(dist)) return;
        clearTimeout(settling);
        settling = setTimeout(() => {
          const graph = server.environments.client.moduleGraph;
          for (const module of graph.idToModuleMap.values()) {
            if (module.id?.includes("/node_modules/@jwcarman/roux-web/")) graph.invalidateModule(module);
          }
          server.ws.send({ type: "full-reload" });
        }, 300);
      });
      server.middlewares.use((req, res, next) => {
        if (req.url?.includes("/node_modules/@jwcarman/roux-web/")) {
          const setHeader = res.setHeader.bind(res);
          res.setHeader = (name, value) => setHeader(name, name.toLowerCase() === "cache-control" ? "no-cache" : value);
        }
        next();
      });
    },
  };
}

export default defineConfig({
  // The router plugin generates src/routeTree.gen.ts from src/routes/ and splits each route into its
  // own chunk; it must come before react(). Its settings are in tsr.config.json. Under Vitest it
  // leaves out its hot-reload code, which no test can reach, so a route file's coverage is its own
  // code.
  plugins: [
    tanstackRouter({ codeSplittingOptions: { addHmr: !process.env.VITEST } }),
    react(),
    serverShell(),
    freshRouxWeb(),
  ],
  // Inside roux's own repository roux-web is a link to its source. Resolving through a link rather
  // than to its real path makes its imports of React and the other peers find this app's
  // node_modules, so there is one React; from npm it changes nothing. Vitest reads this too.
  resolve: { preserveSymlinks: true },
  // Vite's dev server pre-bundles dependencies into node_modules/.vite and reuses that copy until the
  // lockfile, config or a package version changes. It skips a linked package only when it resolves to
  // its real path, and preserveSymlinks above stops that, so a rebuilt roux-web would go on being
  // served from the old copy (a page that fails to load with "Importing binding name ... is not
  // found"). Excluded, roux-web's dist is served as it is, and a reload picks up each rebuild; the one
  // name covers every entry point. Vite's scan does not read an excluded package, so the peers only
  // roux-web imports are listed in include to be pre-bundled (they are CommonJS or many files);
  // without that the page fails on a module that is not an ES module. A peer roux-web starts
  // importing goes in this list.
  optimizeDeps: {
    exclude: ["@jwcarman/roux-web"],
    include: [
      "@a2ui/react",
      "@a2ui/web_core",
      "@a2ui/web_core/v1_0",
      "@chakra-ui/react/anatomy",
      "@emotion/cache",
      "@emotion/react",
      "@jwcarman/a2ui-chakra",
      "@jwcarman/a2ui-chakra/catalog",
      "@jwcarman/a2ui-chakra-charts",
      "@jwcarman/a2ui-chakra-charts/catalog",
      "@jwcarman/a2ui-surface-schema",
      "@tanstack/react-form",
      "culori",
      "date-fns",
      "next-themes",
      "react-icons/fa6",
      "react-icons/lu",
      "react-icons/si",
      "zod3",
    ],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // A surface's runtime (the A2UI SDK and the Zod 3 its schemas are built on) is large: it loads in chunks of its
    // own, beside the page's, rather than as one chunk over the size browsers fetch well.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "a2ui", test: /node_modules[\\/]@a2ui[\\/]web_core[\\/]src/ },
            { name: "zod3", test: /node_modules[\\/](zod3|@a2ui[\\/]web_core[\\/]node_modules[\\/]zod)[\\/]/ },
          ],
        },
      },
    },
  },
  // Every script and style tag Vite writes carries this placeholder, and a <meta property="csp-nonce">
  // holds it for the app's own use. The server replaces it with a fresh nonce on each response
  // (roux serves the shell), matching its Content-Security-Policy header.
  html: { cspNonce: "__CSP_NONCE__" },
  server: {
    // Not the next free port: the address in `make dev`'s output and in PUBLIC_URL is this one.
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": backend,
      "/api/roux/auth": backend,
    },
  },
  // Tests run in Node; a component or hook test opts into jsdom with a `@vitest-environment jsdom` docblock.
  // roux-web goes through Vite, not Node's loader: inside roux's repository Node would follow the
  // link to roux's source and load React and the other peers from roux's own node_modules, a second
  // React.
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/testing/setup.ts"],
    // Longer than the five seconds roux's setup gives findBy and waitFor, so a lookup that fails says what it
    // looked for and shows the page, instead of the test timing out.
    testTimeout: 15_000,
    server: { deps: { inline: ["@jwcarman/roux-web"] } },
    // Every line, branch, function and statement covered, or the build fails. Generated files and
    // test helpers are not the app's code.
    coverage: {
      provider: "v8",
      // lcov is what SonarCloud reads; text is the summary printed after the run.
      reporter: ["text", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.*", "src/testing/**", "src/routeTree.gen.ts", "src/permissions.gen.ts"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
