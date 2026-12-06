// The Calendar primitive: its bound paths handed to the renderer (calendar/CalendarView), and the range it shows
// written to from and to, which its query reads.
import type { ReactComponentImplementation } from "@a2ui/react";
import { Box } from "@chakra-ui/react";
import { useEffect } from "react";
import { rouxCatalog } from "../../a2ui";
import { CalendarView, type CalendarItemOf } from "../../calendar/CalendarView";
import { rangeOf, validDate, type CalendarLayout, type CalendarViewName } from "../../calendar/range";
import { useToday } from "../../organization/useToday";
import { asRows, isServerPage } from "./data";
import { chosenText, defineComponent, formatValue, useComponentId, type Tone } from "./component";

const { Calendar: CalendarApi } = rouxCatalog.apis;

type Row = { [field: string]: unknown };
type Fields = { day: string; time?: string; title: string };
type Badge = { field: string; tones?: { [value: string]: Tone } };
type Link = { to: string; params: { [param: string]: string } };

/**
 * A row as the renderer draws it. Its id is its place in the page (it keys the item, nothing more); a row with no day
 * is in no day the calendar shows, and one with no time (or no time field) is all day.
 */
function itemOf(row: Row, index: number, fields: Fields, badge?: Badge, link?: Link): CalendarItemOf {
  return {
    id: String(index),
    day: formatValue(row[fields.day]),
    time: formatValue(fields.time && row[fields.time]) || null,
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
  // The query reads from and to: they follow the range shown (the data model ignores a write of the same value).
  useEffect(() => {
    setFrom(from);
    setTo(to);
  }, [from, to, setFrom, setTo]);

  const items = asRows(props.rows).map((row, index) => itemOf(row, index, props.fields, props.badge, props.link));
  return (
    <Box data-component-id={useComponentId()} width="100%" minW="0">
      <CalendarView
        items={items}
        capped={isServerPage(props.rows) && props.rows.pagination.hasNext}
        views={views}
        layouts={props.layouts ?? ["stacked"]}
        date={props.date as string}
        view={props.view as string | undefined}
        layout={props.layout as string | undefined}
        navigation={props.navigation ?? true}
        emptyText={chosenText(props.emptyText) ?? "Nothing planned"}
        onDateChange={props.setDate as (date: string) => void}
        onViewChange={props.setView as (view: CalendarViewName) => void}
        onLayoutChange={props.setLayout as (layout: CalendarLayout) => void}
      />
    </Box>
  );
});

export const calendarComponents: ReactComponentImplementation[] = [Calendar];
