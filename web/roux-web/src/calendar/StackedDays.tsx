// Day, Work week and Week, stacked: a column a day, its items in the order they happen.
import { Box, Grid, Stack, Text } from "@chakra-ui/react";
import { CalendarItem, type CalendarItemOf } from "./CalendarItem";
import { DayHeading, dayName, dayParts, isWeekend } from "./DayHeading";

export type DaysProps = {
  days: string[];
  items: Map<string, CalendarItemOf[]>;
  today: string;
  emptyText: string;
  onOpenDay?: (day: string) => void;
};

export function StackedDays({ days, items, today, emptyText, onOpenDay }: Readonly<DaysProps>) {
  return (
    <Grid templateColumns={`repeat(${days.length}, minmax(0, 1fr))`} borderWidth="1px" borderRadius="md">
      {days.map((day, i) => {
        const isToday = day === today;
        const { weekday, number } = dayParts(day);
        const list = items.get(day) ?? [];
        return (
          <Box
            as="section"
            key={day}
            aria-label={dayName(day)}
            aria-current={isToday ? "date" : undefined}
            borderStartWidth={i === 0 ? "0" : "1px"}
            bg={isWeekend(day) && days.length > 1 ? "bg.subtle" : undefined}
            p="2"
            minH="48"
            minW="0"
          >
            <DayHeading day={day} onOpen={onOpenDay}>
              <Text textStyle="xs" fontWeight="semibold" color="fg.muted" textTransform="uppercase">
                {weekday}
              </Text>
              <Text
                textStyle="lg"
                fontWeight="semibold"
                lineHeight="1.2"
                display="inline-block"
                px={isToday ? "2" : undefined}
                borderRadius="full"
                bg={isToday ? "colorPalette.solid" : undefined}
                color={isToday ? "colorPalette.contrast" : undefined}
              >
                {number}
              </Text>
            </DayHeading>
            {list.length === 0 ? (
              <Text textStyle="xs" color="fg.subtle" mt="2">
                {emptyText}
              </Text>
            ) : (
              <Stack as="ul" gap="1" mt="2" listStyleType="none">
                {list.map((item) => (
                  <CalendarItem key={item.id} item={item} />
                ))}
              </Stack>
            )}
          </Box>
        );
      })}
    </Grid>
  );
}
