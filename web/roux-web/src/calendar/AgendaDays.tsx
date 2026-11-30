// Agenda: a row a day, its name on the left and its items by time, as Roux The Day's Week page drew them.
import { Badge, Flex, Stack, Text } from "@chakra-ui/react";
import { ItemTitle, timeOf } from "./CalendarItem";
import { DayHeading, dayName, dayParts } from "./DayHeading";
import type { DaysProps } from "./StackedDays";

export function AgendaDays({ days, items, today, emptyText, onOpenDay }: Readonly<DaysProps>) {
  return (
    <Stack gap="0" borderBottomWidth="1px">
      {days.map((day) => {
        const isToday = day === today;
        const { weekday, number } = dayParts(day);
        const list = items.get(day) ?? [];
        return (
          <Flex
            as="section"
            key={day}
            aria-label={dayName(day)}
            aria-current={isToday ? "date" : undefined}
            gap="4"
            py="3"
            borderTopWidth="1px"
          >
            <Stack gap="0" w="16" flexShrink="0">
              <DayHeading day={day} onOpen={onOpenDay}>
                <Text textStyle="xs" fontWeight="semibold" color="fg.muted" textTransform="uppercase">
                  {weekday}
                </Text>
                <Text textStyle="2xl" fontWeight="semibold" lineHeight="1.1">
                  {number}
                </Text>
              </DayHeading>
              {isToday && (
                <Badge size="xs" colorPalette="blue" alignSelf="flex-start" mt="1">
                  Today
                </Badge>
              )}
            </Stack>
            {list.length === 0 ? (
              <Text textStyle="sm" color="fg.subtle" pt="1">
                {emptyText}
              </Text>
            ) : (
              <Stack as="ul" gap="2" listStyleType="none" pt="1" flex="1" minW="0">
                {list.map((item) => (
                  <Flex as="li" key={item.id} gap="3" align="baseline" data-tone={item.tone}>
                    <Text textStyle="sm" color="fg.muted" w="16" flexShrink="0">
                      {timeOf(item)}
                    </Text>
                    <Text textStyle="sm" fontWeight="medium">
                      <ItemTitle item={item} />
                    </Text>
                  </Flex>
                ))}
              </Stack>
            )}
          </Flex>
        );
      })}
    </Stack>
  );
}
