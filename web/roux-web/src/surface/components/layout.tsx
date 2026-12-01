// Layout and content components, plus what every catalog component shares: its id on its outer element.
import {
  createComponentImplementation,
  useA2uiSurface,
  useSignalValue,
  type NodeViewProps,
  type ReactComponentImplementation,
} from "@a2ui/react";
import type { ComponentApi } from "@a2ui/web_core";
import { Box, Button, Card, Heading, HStack, Stat, Text, VStack } from "@chakra-ui/react";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { formatDate, formatDateTime, formatTime } from "../../dates";
import { formatMoney, type Money } from "../../money";
import { rouxCatalog } from "../../a2ui";
import { MESSAGE_SPACE } from "../../form/fields/FormField";

const {
  Button: ButtonApi,
  Card: CardApi,
  Column: ColumnApi,
  Heading: HeadingApi,
  Row: RowApi,
  Stat: StatApi,
  Text: TextApi,
} = rouxCatalog.apis;

// ---- Shared by every component ----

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

/** One solid Button's hold on its Form's submit: it holds it while subscribed (mounted), as `useSyncExternalStore` does. */
export type SubmitClaim = {
  subscribe: (onChange: () => void) => () => void;
  /** True for a Button that claimed after another, still mounted: a Form has one solid Button. */
  isExtra: () => boolean;
};

/**
 * A Form's submit (form.tsx makes one per Form): its solid Buttons claim it in the order they mount, and the first
 * one's action is what the Form's TanStack submit runs. When that one unmounts, the next one holds it.
 */
export type FormSubmit = {
  claimant: (action: () => void) => SubmitClaim;
  submit: () => void;
};

/** A new Form's submit, which runs nothing until a solid Button claims it. */
export function newFormSubmit(): FormSubmit {
  let claims: { action: () => void; onChange: () => void }[] = [];
  return {
    claimant: (action) => ({
      subscribe(onChange) {
        const claim = { action, onChange };
        claims = [...claims, claim];
        return () => {
          claims = claims.filter((other) => other !== claim);
          // The ones after it move up: the next one may now hold the submit.
          claims.forEach((other) => other.onChange());
        };
      },
      isExtra: () => claims.findIndex((claim) => claim.action === action) > 0,
    }),
    submit: () => claims[0]?.action(),
  };
}

/** The enclosing Form's submit; null outside a Form. */
export const FormSubmitContext = createContext<FormSubmit | null>(null);

/** Closes the Dialog a component is drawn in, without sending anything; null outside a Dialog. */
export const CloseDialogContext = createContext<(() => void) | null>(null);

type Render<Api extends ComponentApi> = Parameters<typeof createComponentImplementation<Api>>[1];

/** A Row slot's setter for its child's weight; only the slot's own child sees it. */
const SlotWeight = createContext<((weight: number | undefined) => void) | undefined>(undefined);

/** A Row slot's setter for its child's component type (a Button, a CheckboxField...); only the slot's own child sees it. */
const SlotType = createContext<((type: string) => void) | undefined>(undefined);

/** Tells (before the first paint, so the slot never jumps) the slot holding this component its weight (a prop every catalog component may carry) and whether it is a Button. */
function ReportToSlot({ node }: { node: NodeViewProps["node"] }) {
  const { weight } = useSignalValue(node.props) as { weight?: number };
  const setWeight = useContext(SlotWeight);
  const setType = useContext(SlotType);
  useLayoutEffect(() => setWeight?.(weight), [setWeight, weight]);
  // Setting the state it already has costs nothing, so this runs after every render rather than tracking when it changes.
  useLayoutEffect(() => setType?.(node.type));
  return null;
}

/** A catalog component whose render can read its own component id (useComponentId). */
export function defineComponent<Api extends ComponentApi>(api: Api, render: Render<Api>): ReactComponentImplementation {
  const impl = createComponentImplementation(api, render);
  // createComponentImplementation always makes a view; its type only allows for catalogs without one.
  const View = impl.view as ComponentType<NodeViewProps>;
  const WithId = ({ node, buildChild }: NodeViewProps) => (
    <ComponentId.Provider value={node.componentId}>
      <ReportToSlot node={node} />
      <SlotWeight.Provider value={undefined}>
        <SlotType.Provider value={undefined}>
          <View node={node} buildChild={buildChild} />
        </SlotType.Provider>
      </SlotWeight.Provider>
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

export type Format = "text" | "number" | "money" | "date" | "time" | "moment" | "badge" | "list" | "boolean";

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
  if (format === "date") return formatDate(value);
  if (format === "time") return formatTime(value);
  return format === "moment" ? formatDateTime(value) : undefined;
}

function plainText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "number" ? String(value) : "";
}

export const TONES = { neutral: "gray", info: "blue", success: "green", warning: "orange", danger: "red" } as const;
export type Tone = keyof typeof TONES;

// ---- Layout and content ----

/** A2UI's justify and align words, as CSS. */
const FLEX = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
  spaceBetween: "space-between",
  spaceAround: "space-around",
  spaceEvenly: "space-evenly",
} as const;

const Column = defineComponent(ColumnApi, ({ props, buildChild }) => (
  <VStack
    data-component-id={useComponentId()}
    align={FLEX[props.align ?? "stretch"]}
    justify={props.justify && FLEX[props.justify]}
    gap={props.gap ?? 4}
  >
    {buildChildren(props.children, buildChild)}
  </VStack>
));

/**
 * Row children share the width, but never squeeze below a readable minimum: below it (and on phones) they wrap to a
 * column. A child holding a table takes the larger share, and no child can be pushed wider than its slot.
 */
export const ROW_SLOT = {
  minW: { base: "100%", md: "16rem" },
  // A slot whose child shows nothing (a Button whose when is false) takes no room and no gap. The renderer wraps
  // each component in an element of its own, so the slot holds that wrapper, empty.
  css: { "&:has(table)": { flexGrow: 2 }, "&:has(> :empty:only-child)": { display: "none" } },
} as const;

/** Whether the Row places its children (justify set), so they take their own width instead of sharing it. */
const RowJustified = createContext<boolean | undefined>(undefined);

/** How a Row's slot grows: sharing the row's width, or sized to its own content at the bottom. */
function slotFlex(sharing: boolean, atBottom: boolean): string | undefined {
  if (sharing) return "1 1 0";
  return atBottom ? "0 0 auto" : undefined;
}

function RowSlot({ children }: Readonly<{ children: ReactNode }>) {
  const justified = useContext(RowJustified);
  const [weight, setWeight] = useState<number | undefined>(undefined);
  const [type, setType] = useState<string>();
  // A justified Row's child takes its own width, unless it has a weight: then it shares the width like the rest.
  // A Button (or a Dialog) or a CheckboxField always takes its own width (no least width) and lines up with the bottom of the fields
  // beside it. A
  // CheckboxField keeps a message line of its own, as they do; only a Button is lifted over theirs.
  // A Dialog is its button on the page.
  const isButton = type === "Button" || type === "Dialog";
  const atBottom = isButton || type === "CheckboxField";
  const sharing = (!justified || weight !== undefined) && !atBottom;
  return (
    <Box
      data-row-slot=""
      display="flex"
      flexDirection="column"
      {...ROW_SLOT}
      // A Row in a Row (a header's buttons) is as wide as its own children, which keep their least widths.
      minW={atBottom || type === "Row" ? undefined : ROW_SLOT.minW}
      flex={slotFlex(sharing, atBottom)}
      flexGrow={atBottom ? undefined : weight}
      alignSelf={atBottom ? "flex-end" : undefined}
      data-row-button={isButton ? "" : undefined}
    >
      <SlotWeight.Provider value={setWeight}>
        <SlotType.Provider value={setType}>{children}</SlotType.Provider>
      </SlotWeight.Provider>
    </Box>
  );
}

const Row = defineComponent(RowApi, ({ props, buildChild }) => (
  <HStack
    data-component-id={useComponentId()}
    align={FLEX[props.align ?? "stretch"]}
    justify={props.justify && FLEX[props.justify]}
    gap={props.gap ?? 4}
    wrap="wrap"
    css={{ "&:has([data-field-message]) > [data-row-button]": { marginBottom: MESSAGE_SPACE } }}
  >
    <RowJustified.Provider value={props.justify !== undefined}>
      {buildChildren(props.children, buildChild, RowSlot)}
    </RowJustified.Provider>
  </HStack>
));

const HeadingC = defineComponent(HeadingApi, ({ props }) => (
  <Heading data-component-id={useComponentId()} size={props.size ?? "xl"}>
    {props.text}
  </Heading>
));

const TextC = defineComponent(TextApi, ({ props }) => (
  <Text data-component-id={useComponentId()} color={props.muted ? "fg.muted" : undefined}>
    {props.text}
  </Text>
));

const BORDERS: { [tone in Tone]?: string } = { warning: "orange.300", danger: "red.300" };

const ALONE_IN_CARD = {
  padding: 0,
  "& tr": { bg: "transparent" },
  "& [data-table-footer]": { px: "4", pb: "3" },
  "& [data-data-table-empty]": { p: "4" },
} as const;

const CardC = defineComponent(CardApi, ({ props, buildChild }) => (
  <Card.Root data-component-id={useComponentId()} flex="1" minW="0" borderColor={props.tone && BORDERS[props.tone]}>
    {(props.title !== undefined || props.actions !== undefined) && (
      // The title at the start, the actions at the end, on one line while they fit.
      <Card.Header flexDirection="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" gap="3">
        <Card.Title>{props.title}</Card.Title>
        {props.actions !== undefined && (
          <HStack gap="2" wrap="wrap">
            {buildChildren(props.actions, buildChild)}
          </HStack>
        )}
      </Card.Header>
    )}
    {/* A table alone in the Card runs edge to edge: it takes the Card's background, and its cells, footer and empty message carry the padding. The catalog wraps each component in an element of its own, hence the extra level. */}
    <Card.Body css={{ "&:has(> * > :only-child > [data-data-table])": ALONE_IN_CARD }}>
      <VStack align="stretch" gap="4">
        {buildChildren(props.children, buildChild)}
      </VStack>
    </Card.Body>
  </Card.Root>
));

const STAT_COLORS = { accent: "colorPalette.fg", danger: "red.fg" } as const;

/** Whether a Stat's value is worth a tone: not zero (a number, or money in no minor units), and not missing. */
function isSignificant(value: unknown): boolean {
  if (typeof value === "number") return value !== 0;
  if (typeof value === "object" && value !== null) return (value as Money).minorUnits !== 0;
  return false;
}

const StatC = defineComponent(StatApi, ({ props }) => (
  <Stat.Root data-component-id={useComponentId()}>
    <Stat.Label>{props.label}</Stat.Label>
    <Stat.ValueText color={props.tone && isSignificant(props.value) ? STAT_COLORS[props.tone] : undefined}>
      {formatValue(props.value, props.format)}
    </Stat.ValueText>
  </Stat.Root>
));

type SubmitButtonProps = { formSubmit: FormSubmit; disabled: boolean; action: () => unknown; children: ReactNode };

// The Form's submit, as roux's SubmitButton is: a click, or Enter in a field, submits the Form's TanStack form, which
// checks every field first and runs this action only if they pass. A second one says so instead of guessing which one
// Enter presses.
function SubmitButton({ formSubmit, disabled, action, children }: Readonly<SubmitButtonProps>) {
  const id = useComponentId();
  const closeDialog = useContext(CloseDialogContext);
  // The latest action: the agent may redraw the Button while it holds the submit.
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  const [claim] = useState(() => formSubmit.claimant(() => void latest.current()));
  if (useSyncExternalStore(claim.subscribe, claim.isExtra)) {
    return (
      <Text data-component-id={id} color="red.500">
        {children}: a Form has one solid Button, the one Enter presses; make this one outline or ghost
      </Text>
    );
  }
  const submit = (
    <Button data-component-id={id} type="submit" alignSelf="flex-start" disabled={disabled}>
      {children}
    </Button>
  );
  if (closeDialog === null) return submit;
  // In a Dialog, the submit closes the form at the bottom right, Cancel to its left, as dialogs place them.
  return (
    <HStack justify="flex-end" gap="3" pt="4">
      <Button type="button" variant="outline" onClick={closeDialog}>
        Cancel
      </Button>
      {submit}
    </HStack>
  );
}

// In a Form, the solid Button is its submit. An outline or ghost Button (a Cancel), or any Button outside a Form,
// runs its action on its own click and never on Enter.
const ButtonC = defineComponent(ButtonApi, ({ props }) => {
  const id = useComponentId();
  const formSubmit = useContext(FormSubmitContext);
  const variant = props.variant ?? "solid";
  const disabled = props.disabled === true;
  if (props.when === false) return null;
  if (formSubmit !== null && variant === "solid") {
    return (
      <SubmitButton formSubmit={formSubmit} disabled={disabled} action={props.action}>
        {props.label}
      </SubmitButton>
    );
  }
  return (
    <Button
      data-component-id={id}
      type="button"
      alignSelf="flex-start"
      variant={variant}
      disabled={disabled}
      onClick={() => void props.action()}
    >
      {props.label}
    </Button>
  );
});

export const layoutComponents = [Column, Row, HeadingC, TextC, CardC, StatC, ButtonC];
