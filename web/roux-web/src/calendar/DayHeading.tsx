// A day's name as the views label it, and its heading: a button that opens the day when the calendar offers Day.
import { Box, chakra, Text } from "@chakra-ui/react";
import { format } from "date-fns";
import type { ReactNode } from "react";
import { parseIsoDate } from "../dates/dates";

/** `Monday, November 30`: a day's accessible name, the region's label and its heading button's. */
export const dayName = (day: string): string => format(parseIsoDate(day) as Date, "EEEE, MMMM d");

/** `Mon` and `30`, as a heading shows them. */
export const dayParts = (day: string) => {
  const date = parseIsoDate(day) as Date;
  return { weekday: format(date, "EEE"), number: format(date, "d") };
};

/** Saturday or Sunday, shaded in the week's views. */
export const isWeekend = (day: string): boolean => [0, 6].includes((parseIsoDate(day) as Date).getDay());

/** A day's heading: `children` in a button that calls `onOpen` with the day, or as they are when there is none. */
export function DayHeading({
  day,
  onOpen,
  children,
}: Readonly<{ day: string; onOpen?: (day: string) => void; children: ReactNode }>) {
  if (onOpen === undefined) return <Box aria-hidden>{children}</Box>;
  return (
    <chakra.button
      type="button"
      aria-label={dayName(day)}
      onClick={() => onOpen(day)}
      textAlign="start"
      cursor="pointer"
      borderRadius="sm"
      _hover={{ bg: "bg.muted" }}
      _focusVisible={{ outline: "2px solid", outlineColor: "colorPalette.focusRing" }}
    >
      {children}
    </chakra.button>
  );
}

/** A day's weekday over its number, today's number on the theme's palette: Day, Work week and Week head days so. */
export function DayLabel({ day, isToday }: Readonly<{ day: string; isToday: boolean }>) {
  const { weekday, number } = dayParts(day);
  return (
    <>
      <Text textStyle="xs" fontWeight="semibold" color="fg.muted" textTransform="uppercase">
        {weekday}
      </Text>
      <Text
        textStyle="lg"
        fontWeight="semibold"
        lineHeight="1.2"
        {...(isToday
          ? {
              // A low pill with room around the number, two digits included.
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minW: "7",
              // An odd height leaves the digits' 13px an even margin above and below.
              h: "25px",
              px: "2",
              borderRadius: "full",
              bg: "colorPalette.solid",
              color: "colorPalette.contrast",
            }
          : { display: "inline-block" })}
      >
        <Digits>{number}</Digits>
      </Text>
    </>
  );
}

/**
 * A number trimmed to its digits' own height (text-box), so a circle centring it centres the digits themselves, whatever
 * the font's ascent and descent. A browser without text-box shows it untrimmed.
 */
export function Digits({ children }: Readonly<{ children: string }>) {
  return (
    <chakra.span display="block" css={{ textBox: "trim-both cap alphabetic" }}>
      {children}
    </chakra.span>
  );
}
