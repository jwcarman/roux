// The Calendar primitive's renderer: the toolbar (moving, the range's name, the view and layout switches) over the
// view it shows. It keeps nothing itself: the date, view and layout come in as props, and every change goes out
// through a callback, so the app owns where the calendar is. Internal to roux-web: a feature draws a Calendar in a
// surface, never this component.
import { Button, ButtonGroup, Flex, Heading, IconButton, Stack, Text } from "@chakra-ui/react";
import { useSyncExternalStore } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import { useToday } from "../organization/useToday";
import { AgendaDays } from "./AgendaDays";
import type { CalendarItemOf } from "./CalendarItem";
import { MonthGrid } from "./MonthGrid";
import {
  byDay,
  daysOf,
  rangeLabel,
  rangeOf,
  step,
  validDate,
  type CalendarLayout,
  type CalendarViewName,
} from "./range";
import { StackedDays, type DaysProps } from "./StackedDays";
import { TimeGrid } from "./TimeGrid";

export type { CalendarItemOf } from "./CalendarItem";

export type CalendarViewProps = {
  items: CalendarItemOf[];
  /** More items in the range than were fetched: the calendar says it shows the first ones. */
  capped: boolean;
  views: readonly CalendarViewName[];
  layouts: readonly CalendarLayout[];
  /** A day in the range shown; an empty or invalid one is today. */
  date: string;
  /** The view shown; one not among `views` is the first of them. */
  view: string | undefined;
  /** The layout shown; one not among `layouts` is the first of them. */
  layout: string | undefined;
  navigation: boolean;
  emptyText: string;
  onDateChange: (date: string) => void;
  onViewChange: (view: CalendarViewName) => void;
  onLayoutChange: (layout: CalendarLayout) => void;
};

/** What the fetch cap leaves a range showing (CALENDAR_MAX_PAGES pages of 100). */
export const CAP_NOTE = "Showing the first 1,000 items";

const VIEW_LABELS: Record<CalendarViewName, string> = {
  day: "Day",
  workWeek: "Work week",
  week: "Week",
  month: "Month",
  agenda: "Agenda",
};
const LAYOUT_LABELS: Record<CalendarLayout, string> = { stacked: "Stacked", timeGrid: "Grid" };
const LAID_OUT: ReadonlySet<CalendarViewName> = new Set(["day", "workWeek", "week"]);

/** Below Chakra's md breakpoint (48em): a phone, where columns and titles don't fit. */
const NARROW = "(max-width: 47.99em)";
const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useNarrow = (): boolean => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches);

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : allowed[0];
}

function Switch<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: Readonly<{
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}>) {
  return (
    <ButtonGroup role="group" aria-label={label} size="xs" attached>
      {options.map((option) => (
        <Button
          key={option}
          aria-pressed={option === value}
          variant={option === value ? "solid" : "outline"}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </Button>
      ))}
    </ButtonGroup>
  );
}

/** The days drawn as an agenda, stacked columns or a time grid. */
function DaysView({ asAgenda, layout, ...drawn }: Readonly<DaysProps & { asAgenda: boolean; layout: CalendarLayout }>) {
  if (asAgenda) return <AgendaDays {...drawn} />;
  return layout === "stacked" ? <StackedDays {...drawn} /> : <TimeGrid {...drawn} />;
}

export function CalendarView(props: Readonly<CalendarViewProps>) {
  const today = useToday();
  const narrow = useNarrow();
  const view = oneOf(props.view, props.views);
  const layout = oneOf(props.layout, props.layouts);
  const date = validDate(props.date, today);
  const { from, to } = rangeOf(view, date);
  const days = daysOf(from, to);
  const items = byDay(
    props.items,
    (item) => item.day,
    (item) => item.time,
  );
  const onOpenDay = props.views.includes("day")
    ? (day: string) => {
        props.onViewChange("day");
        props.onDateChange(day);
      }
    : undefined;
  const drawn = { days, items, today, emptyText: props.emptyText, onOpenDay };

  return (
    <Stack gap="3" width="100%" minW="0">
      <Flex gap="2" align="center" wrap="wrap">
        {props.navigation && (
          <Flex gap="1" align="center">
            <IconButton
              aria-label="Previous"
              size="xs"
              variant="outline"
              onClick={() => props.onDateChange(step(view, date, -1))}
            >
              <LuChevronLeft />
            </IconButton>
            <Button size="xs" variant="outline" onClick={() => props.onDateChange(today)}>
              Today
            </Button>
            <IconButton
              aria-label="Next"
              size="xs"
              variant="outline"
              onClick={() => props.onDateChange(step(view, date, 1))}
            >
              <LuChevronRight />
            </IconButton>
          </Flex>
        )}
        <Heading as="h2" textStyle="md" ms="1">
          {rangeLabel(view, date)}
        </Heading>
        <Flex gap="2" ms="auto" wrap="wrap">
          {props.views.length > 1 && (
            <Switch
              label="View"
              options={props.views}
              labels={VIEW_LABELS}
              value={view}
              onChange={props.onViewChange}
            />
          )}
          {props.layouts.length > 1 && LAID_OUT.has(view) && (
            <Switch
              label="Layout"
              options={props.layouts}
              labels={LAYOUT_LABELS}
              value={layout}
              onChange={props.onLayoutChange}
            />
          )}
        </Flex>
      </Flex>
      {props.capped && (
        <Text textStyle="sm" color="fg.muted">
          {CAP_NOTE}
        </Text>
      )}
      {view === "month" ? (
        <MonthGrid date={date} items={items} today={today} dots={narrow} onOpenDay={onOpenDay} />
      ) : (
        <DaysView {...drawn} asAgenda={view === "agenda" || (narrow && view !== "day")} layout={layout} />
      )}
    </Stack>
  );
}
