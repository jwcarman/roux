// Day, Work week and Week on a time grid: hours down the side, each item in the hour it starts, all-day items in a
// strip on top. Items have no end time, so each fills its hour's cell; two in one hour sit side by side.
import { Box, Flex, Grid, Text } from "@chakra-ui/react";
import { useLayoutEffect, useRef } from "react";
import { CalendarItem, type CalendarItemOf } from "./CalendarItem";
import { DayHeading, DayLabel, dayName, isWeekend } from "./DayHeading";
import type { DaysProps } from "./StackedDays";
import { organization } from "../organization/organization";
import { byHour, hourOf } from "./hours";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** The hour the grid opens at, unless an item shown starts earlier. */
const OPENS_AT = 8;

/** An hour down the side, as the organization's locale writes one: `9 AM`, `09`. */
const hourLabel = (hour: number): string =>
  new Intl.DateTimeFormat(organization().locale, { hour: "numeric" }).format(new Date(2000, 0, 1, hour));

export function TimeGrid({ days, items, today, onOpenDay }: Readonly<DaysProps>) {
  const columns = `3.5rem repeat(${days.length}, minmax(0, 1fr))`;
  const shown = days.map((day) => {
    const list = items.get(day) ?? [];
    return {
      day,
      allDay: list.filter((item) => hourOf(item.time) === undefined),
      hours: byHour(list, (item) => item.time),
    };
  });
  const opensAt = Math.min(OPENS_AT, ...shown.flatMap(({ hours }) => [...hours.keys()]));
  const scroller = useRef<HTMLDivElement>(null);
  // Opens on the working day, or earlier for an earlier item: the night's empty hours are a scroll up.
  useLayoutEffect(() => {
    const box = scroller.current as HTMLDivElement;
    box.scrollTop = (box.querySelector(`[data-hour-label="${opensAt}"]`) as HTMLElement).offsetTop;
  }, [opensAt]);

  const shade = (day: string) => (isWeekend(day) && days.length > 1 ? "bg.subtle" : undefined);
  return (
    <Box borderWidth="1px" borderRadius="md" overflow="hidden">
      <Grid templateColumns={columns} borderBottomWidth="1px">
        <Box />
        {days.map((day) => (
          <Box
            key={day}
            role="columnheader"
            aria-label={dayName(day)}
            aria-current={day === today ? "date" : undefined}
            borderStartWidth="1px"
            bg={shade(day)}
            p="2"
            minW="0"
          >
            <DayHeading day={day} onOpen={onOpenDay}>
              <DayLabel day={day} isToday={day === today} />
            </DayHeading>
          </Box>
        ))}
      </Grid>
      <Grid role="group" aria-label="All day" templateColumns={columns} borderBottomWidth="1px">
        <Text textStyle="2xs" color="fg.subtle" p="1" textAlign="end">
          All day
        </Text>
        {shown.map(({ day, allDay }) => (
          <Flex
            as="ul"
            key={day}
            direction="column"
            gap="0.5"
            p="0.5"
            minH="7"
            minW="0"
            borderStartWidth="1px"
            bg={shade(day)}
          >
            {allDay.map((item) => (
              <CalendarItem key={item.id} item={item} form="title" />
            ))}
          </Flex>
        ))}
      </Grid>
      <Box ref={scroller} role="group" aria-label="Hours" maxH="32rem" overflowY="auto" position="relative">
        {HOURS.map((hour) => (
          <Grid
            key={hour}
            templateColumns={columns}
            borderTopWidth={hour === 0 ? "0" : "1px"}
            borderColor="border.muted"
          >
            <Text data-hour-label={hour} textStyle="xs" color="fg.subtle" px="1" textAlign="end">
              {hourLabel(hour)}
            </Text>
            {shown.map(({ day, hours }) => (
              <Flex
                as="ul"
                key={day}
                data-day={day}
                data-hour={hour}
                gap="0.5"
                h="10"
                p="0.5"
                minW="0"
                borderStartWidth="1px"
                bg={shade(day)}
                css={{ "& > li": { flex: "1", minWidth: "0" } }}
              >
                {hours.get(hour)?.map((item: CalendarItemOf) => (
                  <CalendarItem key={item.id} item={item} form="cell" />
                ))}
              </Flex>
            ))}
          </Grid>
        ))}
      </Box>
    </Box>
  );
}
