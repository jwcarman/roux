// What roux's own catalog components share: the component id on the outer element, the surface to send through, a
// Dialog's close, building children, and how a value reads.
import {
  createComponentImplementation,
  useA2uiSurface,
  type NodeViewProps,
  type ReactComponentImplementation,
} from "@a2ui/react";
import type { ComponentApi } from "@a2ui/web_core";
import { phoneDisplay, resolveChoice } from "@jwcarman/a2ui-chakra";
import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import { formatDate, formatDateTime, formatTime } from "../../dates";
import { formatMoney, type Money } from "../../money";

const ComponentId = createContext<string | undefined>(undefined);

/** The rendering component's id from the payload; it goes on the outer element as data-component-id. */
export function useComponentId(): string {
  const id = useContext(ComponentId);
  if (id === undefined)
    throw new Error("useComponentId is for a catalog component's render: build it with defineComponent.");
  return id;
}

/** The surface the rendering component is drawn on, to send an event through it (a row action's). */
export function useSurfaceModel(): NonNullable<ReturnType<typeof useA2uiSurface>> {
  const surface = useA2uiSurface();
  if (surface === undefined) {
    throw new Error(
      "A catalog component renders only inside a surface: render it with <Surface> (or the SDK's <A2uiSurface>).",
    );
  }
  return surface;
}

/** Closes the Dialog a component is drawn in, without sending anything; null outside a Dialog. */
export const CloseDialogContext = createContext<(() => void) | null>(null);

type Render<Api extends ComponentApi> = Parameters<typeof createComponentImplementation<Api>>[1];

/** A catalog component whose render can read its own component id (useComponentId). */
export function defineComponent<Api extends ComponentApi>(api: Api, render: Render<Api>): ReactComponentImplementation {
  const impl = createComponentImplementation(api, render);
  // createComponentImplementation always makes a view; its type only allows for catalogs without one.
  const View = impl.view as ComponentType<NodeViewProps>;
  const WithId = ({ node, buildChild }: NodeViewProps) => (
    <ComponentId.Provider value={node.componentId}>
      <View node={node} buildChild={buildChild} />
    </ComponentId.Provider>
  );
  return { ...impl, view: WithId };
}

type ChildRef = string | { id: string; basePath: string };

/** Builds a ChildList's children, keyed by id (and scope, for template children); `Wrap` may put each in its own box. */
export function buildChildren(
  refs: unknown,
  buildChild: (id: string, basePath?: string) => ReactNode,
  Wrap: (props: { children: ReactNode }) => ReactNode = Slot,
): ReactNode[] {
  return (refs as ChildRef[]).map((ref) =>
    typeof ref === "string" ? (
      <Wrap key={ref}>{buildChild(ref)}</Wrap>
    ) : (
      <Wrap key={`${ref.id}@${ref.basePath}`}>{buildChild(ref.id, ref.basePath)}</Wrap>
    ),
  );
}
function Slot({ children }: Readonly<{ children: ReactNode }>) {
  return <>{children}</>;
}

export type Format = "text" | "number" | "money" | "phone" | "date" | "time" | "moment" | "badge" | "list" | "boolean";

/** A value as the owner reads it: money and dates follow the organization's locale and currency. */
export function formatValue(value: unknown, format?: Format): string {
  if (value == null) return "";
  return formatAs(value, format) ?? plainText(value);
}

/** The value in the format that applies to its kind, or undefined when none does: it reads as plain text. */
function formatAs(value: unknown, format?: Format): string | undefined {
  if (format === "money" && typeof value === "object") return formatMoney(value as Money);
  if (format === "list" && Array.isArray(value)) return value.map((item) => formatValue(item)).join(", ");
  if (typeof value !== "string") return undefined;
  if (format === "phone") return phoneDisplay(value);
  if (format === "date") return formatDate(value);
  if (format === "time") return formatTime(value);
  return format === "moment" ? formatDateTime(value) : undefined;
}

function plainText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "number" ? String(value) : "";
}

export const TONES = { neutral: "gray", info: "blue", success: "green", warning: "orange", error: "red" } as const;
export type Tone = keyof typeof TONES;

/**
 * The text a conditional text prop (`emptyText`) stands for: the text itself, or the `then` of the first rule whose
 * `if` is true, which web_core has already resolved (a path, a formatString). Undefined when it is left out, so the
 * component's own default shows. Every component reads such a prop through this, so the rule cannot drift.
 */
export function chosenText(value: unknown): string | undefined {
  const chosen = resolveChoice(value);
  return typeof chosen === "string" ? chosen : undefined;
}
