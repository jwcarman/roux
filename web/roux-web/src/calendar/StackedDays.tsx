// Day, Work week and Week, stacked: a column a day, its items in the order they happen.
import { Box, Grid, Stack, Text } from "@chakra-ui/react";
import { CalendarItem, type CalendarItemOf } from "./CalendarItem";
import { DayHeading, DayLabel, dayName, isWeekend } from "./DayHeading";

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
              <DayLabel day={day} isToday={isToday} />
            </DayHeading>
            {list.length === 0 ? (
              <Text textStyle="xs" color="fg.subtle" mt="2">
                {emptyText}
              </Text>
            ) : (
              <Stack as="ul" gap="1" mt="2" listStyleType="none">
                {list.map((item) => (
                  <CalendarItem key={item.id} item={item} form="block" />
                ))}
              </Stack>
            )}
          </Box>
        );
      })}
    </Grid>
  );
}
