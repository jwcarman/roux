// A surface's props against the catalog's schemas: the page checks each component with the same schema and refuses
// to draw one that fails, so the surface is refused first, naming the component and the prop.
import { rouxCatalog } from "./primitives";
import type { SurfaceProblem } from "./surfaceProblem";
import type { SurfaceJson } from "./surfaceTypes";

type SafeParse =
  { success: true } | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } };

/**
 * Each prop that is not what roux's catalog allows (a word outside a prop's set, a value of the wrong kind), one
 * problem per issue. A component the catalog doesn't define is not checked here (the surface's schema refuses it).
 */
export function checkProps(surface: Pick<SurfaceJson, "components">): SurfaceProblem[] {
  const apis = new Map<string, { safeParse(value: unknown): SafeParse }>(
    rouxCatalog.definition.collections.flatMap((collection) =>
      collection.apis.map((api) => [api.name, api.schema as { safeParse(value: unknown): SafeParse }] as const),
    ),
  );
  return surface.components.flatMap((component) => {
    // A component's schema is its props: the id and the component name are the surface's, not the component's.
    const props = Object.fromEntries(Object.entries(component).filter(([key]) => key !== "id" && key !== "component"));
    const read = apis.get(component.component)?.safeParse(props);
    if (read === undefined || read.success) return [];
    return read.error.issues.map((issue) => ({
      code: "propNotAllowed",
      component: component.id,
      prop: String(issue.path[0]),
      message:
        `${component.id} (${component.component}) is not what the catalog allows: ` +
        `${issue.path.join(".")}: ${issue.message}`,
    }));
  });
}
