// Records from the data model: DataTable (roux's TableView) for desks, CardList for phones, DataList for one record.
import type { ReactComponentImplementation } from "@a2ui/react";
import {
  Badge,
  Box,
  Button,
  Card,
  CloseButton,
  Link as ChakraLink,
  DataList,
  HStack,
  IconButton,
  Popover,
  Portal,
  Text,
  VStack,
} from "@chakra-ui/react";
import { LuCircleAlert, LuInfo } from "react-icons/lu";
import { Link as RouterLink, useNavigate } from "@tanstack/react-router";
import {
  functionalUpdate,
  getCoreRowModel,
  useReactTable,
  type CellContext,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { z } from "zod3";
import { rouxCatalog } from "../../a2ui";
import { TableView } from "../../table";
import {
  chosenText,
  defineComponent,
  formatValue,
  TONES,
  useComponentId,
  useSurfaceModel,
  type Tone,
} from "./component";

const { CardList: CardListApi, DataList: DataListApi, DataTable: DataTableApi } = rouxCatalog.apis;

type Record = { [field: string]: unknown };
type Tones = { [value: string]: Tone };

function ToneBadge({ value, tones }: Readonly<{ value: unknown; tones?: Tones }>) {
  const text = formatValue(value);
  const palette = TONES[tones?.[text] ?? "neutral"];
  return (
    <Badge colorPalette={palette} data-palette={palette}>
      {text}
    </Badge>
  );
}

/** roux_delivery's states, in roux's words and tones: the same on every app's page. */
const DELIVERY: { [state: string]: { words: string; tone: Tone } } = {
  delivered: { words: "Delivered", tone: "success" },
  sent: { words: "Sent", tone: "neutral" },
  sending: { words: "Sending", tone: "neutral" },
  not_delivered: { words: "Not delivered", tone: "error" },
};

/** A delivery state in roux's words and tone; a state roux does not know shows as it is, neutral. */
const deliveryOf = (state: unknown): { words: string; tone: Tone } =>
  DELIVERY[String(state)] ?? { words: formatValue(state), tone: "neutral" };

function DeliveryBadge({ state }: Readonly<{ state: unknown }>) {
  const { words, tone } = deliveryOf(state);
  return <ToneBadge value={words} tones={{ [words]: tone }} />;
}

type Columns = z.infer<typeof DataTableApi.schema>["columns"];
type Column = Columns[number];
type Actions = NonNullable<z.infer<typeof DataTableApi.schema>["actions"]>;

/** The actions a row shows: those without a `when`, and those whose `when` field is true on it. */
const shownOn = (actions: Actions, row: Record): Actions =>
  actions.filter((action) => action.when === undefined || row[action.when] === true);

/**
 * A row's action buttons: each sends its event through the surface (as a Button's does) carrying the row's fields its
 * context names; one with a `when` shows only on a row where that field is true.
 */
function RowActions({ actions, row }: Readonly<{ actions: Actions; row: Record }>) {
  const surface = useSurfaceModel();
  const id = useComponentId();
  return (
    <HStack gap="2" justify="flex-end">
      {shownOn(actions, row).map((action) => (
        <Button
          key={action.event}
          size="xs"
          variant="outline"
          onClick={() => {
            const context = Object.fromEntries(Object.entries(action.context).map(([key, field]) => [key, row[field]]));
            void surface.dispatchAction({ event: { name: action.event, context } }, id);
          }}
        >
          {action.label}
        </Button>
      ))}
    </HStack>
  );
}

/** A page of a list the server pages, as roux's page.Page answers it. */
export type ServerPage = {
  data: Record[];
  pagination: {
    pageIndex: number;
    pageSize: number;
    totalElementCount: number;
    totalPageCount: number;
    hasNext: boolean;
  };
};
export const isServerPage = (rows: unknown): rows is ServerPage =>
  Array.isArray((rows as Partial<ServerPage> | undefined)?.data);
/** A list's rows: the records of the page it is bound to (a query's answer), none while there is no page. */
export const asRows = (rows: unknown): Record[] => (isServerPage(rows) ? rows.data : []);

/** A row's React key: its id when it has one, else its content, which is all that tells two rows apart. */
function rowKeyOf(row: Record): string {
  return typeof row.id === "string" ? row.id : JSON.stringify(row);
}

/** A cell with nothing to show: no value, an empty string or an empty list. */
const isEmpty = (value: unknown): boolean =>
  value == null || value === "" || (Array.isArray(value) && value.length === 0);

/** A link's route params, each read from the row's field it names. */
const paramsOf = (link: { params: { [name: string]: string } }, row: Record): { [name: string]: unknown } =>
  Object.fromEntries(Object.entries(link.params).map(([name, field]) => [name, row[field]]));

/** A cell's text, or, for a column with a link, a link to the app route whose params are the row's fields. */
function Cell({ column, value, row }: Readonly<{ column: Column; value: unknown; row: Record }>) {
  if (column.emptyText !== undefined && isEmpty(value)) return <Text color="fg.muted">{column.emptyText}</Text>;
  if (column.format === "badge") return <ToneBadge value={value} tones={column.tones} />;
  if (column.format === "delivery") return isEmpty(value) ? null : <DeliveryBadge state={value} />;
  const text = formatValue(value, column.format);
  if (!column.link) return text;
  const params = paramsOf(column.link, row);
  return (
    <ChakraLink asChild>
      <RouterLink to={column.link.to} params={params}>
        {text}
      </RouterLink>
    </ChakraLink>
  );
}

type Direction = "ASC" | "DESC";

/** The table's sort state: sorted by `sortBy`, descending when `direction` says DESC; not sorted without a `sortBy`. */
export function sortingOf(sortBy: string | undefined, direction: Direction | undefined): SortingState {
  return sortBy ? [{ id: sortBy, desc: direction === "DESC" }] : [];
}

type Paging = {
  setPageIndex: (index: number) => void;
  sortBy?: string;
  sortDirection?: Direction;
  setSortBy: (sortBy: string) => void;
  setSortDirection: (direction: Direction) => void;
};

/** The renderer of a column's cells, made outside the table so the table keeps one renderer per column. */
const cellOf =
  (column: Column) =>
  (info: CellContext<Record, unknown>): ReactNode => (
    <Cell column={column} value={info.getValue()} row={info.row.original} />
  );

/** The renderer of the actions column's cells. */
const actionsCellOf =
  (actions: Actions) =>
  (info: CellContext<Record, unknown>): ReactNode => <RowActions actions={actions} row={info.row.original} />;

/**
 * The server pages and sorts: the table shows the page it was given. Paging writes `pageIndex`; a sortable
 * header writes `sortBy` (its column's `sort`) and flips `sortDirection`, and goes back to the first page.
 */
function ServerTableView({
  columns,
  actions,
  page,
  paging,
  emptyText,
}: Readonly<{
  columns: Columns;
  actions?: Actions;
  page: ServerPage;
  paging: Paging;
  emptyText?: string;
}>) {
  const defs = columns.map<ColumnDef<Record>>((c) => ({
    id: c.sort ?? c.field,
    header: c.header,
    enableSorting: c.sort !== undefined,
    sortDescFirst: false,
    accessorFn: (row) => row[c.field],
    cell: cellOf(c),
    // Amounts and counts line up at the end, as a ledger's do.
    meta: c.format === "money" || c.format === "number" ? { align: "end" } : {},
  }));
  // The actions column is there only while a row on the page shows an action: an empty column is space for nothing.
  if (actions !== undefined && page.data.some((row) => shownOn(actions, row).length > 0)) {
    defs.push({
      id: "actions",
      header: "",
      meta: { align: "end" },
      cell: actionsCellOf(actions),
    });
  }
  // A row opens where its first linked column goes: the record's own page, a click away anywhere on the row.
  const navigate = useNavigate();
  const opens = columns.find((c) => c.link !== undefined)?.link;
  const onRowClick = opens && ((row: Record) => void navigate({ to: opens.to, params: paramsOf(opens, row) }));
  const { pageIndex, pageSize, totalElementCount, totalPageCount } = page.pagination;
  const sorting = sortingOf(paging.sortBy, paging.sortDirection);
  const table = useReactTable({
    data: page.data,
    columns: defs,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    enableSortingRemoval: false,
    rowCount: totalElementCount,
    pageCount: totalPageCount,
    state: { pagination: { pageIndex, pageSize }, sorting },
    onPaginationChange: (updater) => {
      paging.setPageIndex(functionalUpdate(updater, { pageIndex, pageSize }).pageIndex);
    },
    onSortingChange: (updater) => {
      const [next] = functionalUpdate(updater, sorting);
      paging.setSortBy(next.id);
      paging.setSortDirection(next.desc ? "DESC" : "ASC");
      paging.setPageIndex(0);
    },
  });
  return <TableView table={table} emptyText={emptyText ?? "Nothing yet"} fixedPageSize onRowClick={onRowClick} />;
}

const DataTable = defineComponent(DataTableApi, ({ props }) => (
  // The table scrolls inside its box rather than spilling out of its Card.
  <Box data-component-id={useComponentId()} data-data-table="" width="100%" minW="0" maxW="100%" overflowX="auto">
    {isServerPage(props.rows) ? (
      <ServerTableView
        columns={props.columns}
        actions={props.actions}
        page={props.rows}
        paging={props}
        emptyText={chosenText(props.emptyText)}
      />
    ) : (
      <Text color="fg.muted" data-data-table-empty="">
        {chosenText(props.emptyText) ?? "Nothing yet"}
      </Text>
    )}
  </Box>
));

type CardLink = NonNullable<z.infer<typeof CardListApi.schema>["link"]>;

/** A card, or with a link, a card that is a link to its record's page: a tap anywhere on it opens the page. */
function OpenableCard({ link, row, children }: Readonly<{ link?: CardLink; row: Record; children: ReactNode }>) {
  if (!link) return <Card.Root size="sm">{children}</Card.Root>;
  return (
    <Card.Root size="sm" asChild _hover={{ bg: "bg.muted" }}>
      <RouterLink to={link.to} params={paramsOf(link, row)}>
        {children}
      </RouterLink>
    </Card.Root>
  );
}

const CardList = defineComponent(CardListApi, ({ props }) => {
  const rows = asRows(props.rows);
  return (
    <VStack data-component-id={useComponentId()} align="stretch" gap="3">
      {rows.length === 0 ? (
        <Text color="fg.muted">{chosenText(props.emptyText) ?? "Nothing yet"}</Text>
      ) : (
        rows.map((row) => (
          <OpenableCard key={rowKeyOf(row)} link={props.link} row={row}>
            <Card.Body>
              <HStack justify="space-between" align="flex-start" gap="3">
                <VStack align="stretch" gap="1" minW="0">
                  <Text fontWeight="bold">{formatValue(row[props.title])}</Text>
                  {props.lines.map((line) => (
                    <Text key={line.field} color="fg.muted">
                      {formatValue(row[line.field], line.format)}
                    </Text>
                  ))}
                </VStack>
                {props.badge && <ToneBadge value={row[props.badge.field]} tones={props.badge.tones} />}
              </HStack>
            </Card.Body>
          </OpenableCard>
        ))
      )}
    </VStack>
  );
});

/** What a DataList shows for a missing value when its item names no emptyText: a dash, not a blank. */
const NO_VALUE = "—";

type Items = z.infer<typeof DataListApi.schema>["items"];

/** The words and tone an item's value shows as: a delivery's in roux's words, a badge's by its tones, else no tone. */
function shownAs(item: Items[number], value: unknown): { words: string; tone?: Tone } {
  if (item.format === "delivery") return deliveryOf(value);
  const words = formatValue(value, item.format);
  return { words, tone: item.format === "badge" ? item.tones?.[words] : undefined };
}

/**
 * An item's value, and, when the record has its detail (why a delivery failed), a button after it whose popover
 * says it: the value stays the summary, the reason one tap away (a tap, not a hover, so a phone shows it). The
 * button and the popover's heading take the value's tone: a red alert beside "Not delivered", a grey info elsewhere.
 * The detail keeps its line breaks, one line per reason.
 */
function ItemValue({ item, record }: Readonly<{ item: Items[number]; record: Record }>) {
  const cell = (
    <Cell
      column={{ ...item, header: item.label, emptyText: item.emptyText ?? NO_VALUE }}
      value={record[item.field]}
      row={record}
    />
  );
  if (item.detail === undefined || isEmpty(record[item.detail])) return cell;
  const { words, tone } = shownAs(item, record[item.field]);
  const alert = tone === "error" || tone === "warning";
  const color = alert ? `${TONES[tone]}.fg` : "fg.muted";
  const Icon = alert ? LuCircleAlert : LuInfo;
  return (
    <HStack gap="1">
      {cell}
      <Popover.Root positioning={{ placement: "bottom-start" }} lazyMount unmountOnExit>
        <Popover.Trigger asChild>
          <IconButton aria-label={`About ${item.label}`} data-alert={alert} size="2xs" variant="ghost" color={color}>
            <Icon />
          </IconButton>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content width="auto" maxW="min(var(--chakra-sizes-sm), calc(100vw - 2rem))">
              <Popover.Arrow />
              <Popover.CloseTrigger asChild position="absolute" top="2" insetEnd="2">
                <CloseButton size="2xs" />
              </Popover.CloseTrigger>
              <Popover.Header pe="10">
                <Popover.Title display="flex" alignItems="center" gap="2" fontWeight="semibold">
                  <Box as="span" color={color} display="inline-flex">
                    <Icon />
                  </Box>
                  {words}
                </Popover.Title>
              </Popover.Header>
              <Popover.Body pt="0">
                <Popover.Description color="fg.muted" whiteSpace="pre-line" ps="6">
                  {formatValue(record[item.detail])}
                </Popover.Description>
              </Popover.Body>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
    </HStack>
  );
}

/**
 * One record's fields, each label beside its value. The labels share one column, as wide as the longest, so the values
 * line up whatever the labels say: each item lays its label and value straight into the list's grid.
 */
const DataListC = defineComponent(DataListApi, ({ props }) => {
  const shown = (props.record ?? {}) as Record;
  const isAmount = (item: { format?: string }) => item.format === "money" || item.format === "number";
  // A list of only amounts sets them flush right, as a receipt's; in a mix, an amount stays beside its label like the rest.
  const flushRight = props.items.every(isAmount);
  return (
    <DataList.Root
      data-component-id={useComponentId()}
      orientation="horizontal"
      display="grid"
      gridTemplateColumns="max-content 1fr"
      columnGap="4"
      rowGap="3"
    >
      {props.items
        .filter((item) => item.hideWhenEmpty !== true || !isEmpty(shown[item.field]))
        .map((item) => (
          <DataList.Item key={item.field} display="contents">
            <DataList.ItemLabel>{item.label}</DataList.ItemLabel>
            <DataList.ItemValue
              {...(isAmount(item) ? { fontVariantNumeric: "tabular-nums" } : {})}
              {...(flushRight ? { justifySelf: "end" } : {})}
            >
              <ItemValue item={item} record={shown} />
            </DataList.ItemValue>
          </DataList.Item>
        ))}
    </DataList.Root>
  );
});

export const dataComponents: ReactComponentImplementation[] = [DataTable, CardList, DataListC];
