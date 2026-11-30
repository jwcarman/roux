// The Calendar primitive: its bound paths handed to the renderer (calendar/CalendarView), and the range it shows
// written to from and to, which its query reads.
import { Box } from "@chakra-ui/react";
import { useEffect } from "react";
import { rouxCatalog } from "../../a2ui";
import { CalendarView, type CalendarItemOf } from "../../calendar/CalendarView";
import { rangeOf, validDate, type CalendarLayout, type CalendarViewName } from "../../calendar/range";
import { useToday } from "../../organization/useToday";
import { defineComponent, formatValue, useComponentId, type Tone } from "./layout";

const { Calendar: CalendarApi } = rouxCatalog.apis;

type Row = { [field: string]: unknown };
type Fields = { day: string; time?: string; title: string };
type Badge = { field: string; tones?: { [value: string]: Tone } };
type Link = { to: string; params: { [param: string]: string } };

const rowsOf = (rows: unknown): Row[] => {
  const data = (rows as { data?: unknown } | null | undefined)?.data;
  return Array.isArray(data) ? (data as Row[]) : [];
};

const cappedOf = (rows: unknown): boolean =>
  (rows as { pagination?: { hasNext?: unknown } } | null | undefined)?.pagination?.hasNext === true;

/** A row as the renderer draws it; none for a row with no day. */
function itemOf(row: Row, fields: Fields, badge?: Badge, link?: Link): CalendarItemOf | undefined {
  const day = row[fields.day];
  if (typeof day !== "string") return undefined;
  const time = fields.time === undefined ? null : row[fields.time];
  return {
    id: formatValue(row.id) || `${day}-${formatValue(row[fields.title])}`,
    day,
    time: typeof time === "string" ? time : null,
    title: formatValue(row[fields.title]),
    tone: badge?.tones?.[formatValue(row[badge.field])],
    to: link && {
      to: link.to,
      params: Object.fromEntries(Object.entries(link.params).map(([name, field]) => [name, formatValue(row[field])])),
    },
  };
}

const Calendar = defineComponent(CalendarApi, ({ props }) => {
  const today = useToday();
  const views = props.views;
  const view = (views.includes(props.view as CalendarViewName) ? props.view : views[0]) as CalendarViewName;
  const { from, to } = rangeOf(view, validDate(props.date, today));
  const { setFrom, setTo } = props;
  // The query reads from and to: they follow the range shown, written only when it moves.
  useEffect(() => {
    if (props.from !== from) setFrom(from);
    if (props.to !== to) setTo(to);
  }, [from, to, props.from, props.to, setFrom, setTo]);

  const items = rowsOf(props.rows)
    .map((row) => itemOf(row, props.fields, props.badge, props.link))
    .filter((item): item is CalendarItemOf => item !== undefined);
  return (
    <Box data-component-id={useComponentId()} width="100%" minW="0">
      <CalendarView
        items={items}
        capped={cappedOf(props.rows)}
        views={views}
        layouts={props.layouts ?? ["stacked"]}
        date={props.date as string}
        view={props.view as string | undefined}
        layout={props.layout as string | undefined}
        navigation={props.navigation ?? true}
        emptyText={props.emptyText ?? "Nothing planned"}
        onDateChange={props.setDate as (date: string) => void}
        onViewChange={props.setView as (view: CalendarViewName) => void}
        onLayoutChange={props.setLayout as (layout: CalendarLayout) => void}
      />
    </Box>
  );
});

export const calendarComponents = [Calendar];
