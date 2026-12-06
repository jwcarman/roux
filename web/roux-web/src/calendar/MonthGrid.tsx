// Month: the month's whole weeks, a cell a day. A cell shows MONTH_ITEMS items and how many more; on a phone, a dot an
// item and a count.
import { Box, Button, Flex, Grid, Stack, Text } from "@chakra-ui/react";
import { format } from "date-fns";
import { parseIsoDate } from "../dates/dates";
import { CalendarItem, paletteOf, type CalendarItemOf } from "./CalendarItem";
import { dayName, dayParts, Digits } from "./DayHeading";
import { daysOf, rangeOf } from "./range";

/** How many items a month cell shows before "+N more". */
export const MONTH_ITEMS = 3;

type MonthProps = {
  date: string;
  items: Map<string, CalendarItemOf[]>;
  today: string;
  dots: boolean;
  onOpenDay?: (day: string) => void;
};

const weeksOf = (days: string[]): string[][] =>
  Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));

export function MonthGrid({ date, items, today, dots, onOpenDay }: Readonly<MonthProps>) {
  const { from, to } = rangeOf("month", date);
  const weeks = weeksOf(daysOf(from, to));
  const month = date.slice(0, 7);
  return (
    <Box role="grid" aria-label={format(parseIsoDate(date) as Date, "MMMM yyyy")} borderWidth="1px" borderRadius="md">
      <Grid role="row" templateColumns="repeat(7, minmax(0, 1fr))" borderBottomWidth="1px">
        {weeks[0].map((day) => (
          <Text
            role="columnheader"
            key={day}
            textStyle="xs"
            fontWeight="semibold"
            color="fg.muted"
            textTransform="uppercase"
            px="2"
            py="1"
          >
            {dayParts(day).weekday}
          </Text>
        ))}
      </Grid>
      {weeks.map((week) => (
        <Grid role="row" key={week[0]} templateColumns="repeat(7, minmax(0, 1fr))" borderTopWidth="1px">
          {week.map((day, i) => (
            <MonthCell
              key={day}
              day={day}
              first={i === 0}
              outside={!day.startsWith(month)}
              isToday={day === today}
              items={items.get(day) ?? []}
              dots={dots}
              onOpenDay={onOpenDay}
            />
          ))}
        </Grid>
      ))}
    </Box>
  );
}

/** The day number's colour: on the solid mark for today, muted for a day outside the month. */
function numberColor(isToday: boolean, outside: boolean): string | undefined {
  if (isToday) return "colorPalette.contrast";
  return outside ? "fg.subtle" : undefined;
}

function MonthCell({
  day,
  first,
  outside,
  isToday,
  items,
  dots,
  onOpenDay,
}: Readonly<{
  day: string;
  first: boolean;
  outside: boolean;
  isToday: boolean;
  items: CalendarItemOf[];
  dots: boolean;
  onOpenDay?: (day: string) => void;
}>) {
  const shown = items.slice(0, MONTH_ITEMS);
  const more = items.length - shown.length;
  return (
    <Box
      role="gridcell"
      aria-label={dayName(day)}
      aria-current={isToday ? "date" : undefined}
      data-outside={outside ? "" : undefined}
      borderStartWidth={first ? "0" : "1px"}
      bg={outside ? "bg.subtle" : undefined}
      p="1"
      minH="24"
      minW="0"
      overflowX="hidden"
    >
      <Text
        textStyle="xs"
        fontWeight="semibold"
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        minW="6"
        h="6"
        px="1"
        borderRadius="full"
        color={numberColor(isToday, outside)}
        bg={isToday ? "colorPalette.solid" : undefined}
      >
        <Digits>{dayParts(day).number}</Digits>
      </Text>
      {dots ? (
        items.length > 0 && (
          <Stack gap="0.5" mt="1">
            <Flex gap="1" wrap="wrap" aria-hidden>
              {items.map((item) => (
                <Box
                  key={item.id}
                  boxSize="1.5"
                  borderRadius="full"
                  colorPalette={paletteOf(item)}
                  bg="colorPalette.solid"
                />
              ))}
            </Flex>
            <Text textStyle="2xs" color="fg.muted">
              {items.length === 1 ? "1 item" : `${items.length} items`}
            </Text>
          </Stack>
        )
      ) : (
        <Stack as="ul" gap="0.5" mt="0.5" listStyleType="none">
          {shown.map((item) => (
            <CalendarItem key={item.id} item={item} form="line" />
          ))}
          {more > 0 &&
            (onOpenDay ? (
              <Button
                variant="plain"
                size="2xs"
                h="auto"
                px="1"
                alignSelf="flex-start"
                color="colorPalette.fg"
                onClick={() => onOpenDay(day)}
              >
                +{more} more
              </Button>
            ) : (
              <Text textStyle="2xs" color="fg.muted" px="1">
                +{more} more
              </Text>
            ))}
        </Stack>
      )}
    </Box>
  );
}
