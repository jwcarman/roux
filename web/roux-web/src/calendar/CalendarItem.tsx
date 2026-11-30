// One item as every view draws it: its time (or All day), its title, a link to its page when it has one, and its
// tone's colour.
import { Box, Link as ChakraLink, Text } from "@chakra-ui/react";
import { Link as RouterLink } from "@tanstack/react-router";
import { TONES, type Tone } from "../surface/components/layout";

/** An item, as the Calendar's adapter makes it from a row. `time` is `HH:mm` (or with seconds), null for all day. */
export type CalendarItemOf = {
  id: string;
  day: string;
  time: string | null;
  title: string;
  tone?: Tone;
  to?: { to: string; params: Record<string, string> };
};

/** The time an item shows: `09:00`, or All day. */
export const timeOf = (item: CalendarItemOf): string => item.time?.slice(0, 5) ?? "All day";

/** The title, as a link to the item's page when it has one. */
export function ItemTitle({ item }: Readonly<{ item: CalendarItemOf }>) {
  if (item.to === undefined) return <>{item.title}</>;
  return (
    <ChakraLink asChild fontWeight="medium">
      <RouterLink to={item.to.to} params={item.to.params}>
        {item.title}
      </RouterLink>
    </ChakraLink>
  );
}

/** The palette an item is drawn in: its tone's, or, with none, the theme's own (inherited, so not set). */
export const paletteOf = (item: CalendarItemOf): string | undefined => item.tone && TONES[item.tone];

/**
 * An item as a small block coloured by its tone, or by the theme's palette when it has none: its time above its
 * title, or on one line when `inline`.
 */
export function CalendarItem({ item, inline = false }: Readonly<{ item: CalendarItemOf; inline?: boolean }>) {
  return (
    <Box
      as="li"
      data-tone={item.tone}
      colorPalette={paletteOf(item)}
      bg="colorPalette.subtle"
      borderStartWidth="3px"
      borderColor="colorPalette.solid"
      borderRadius="sm"
      px="1.5"
      py={inline ? undefined : "1"}
      textStyle="xs"
      display={inline ? "flex" : "block"}
      gap="1"
      overflow="hidden"
      whiteSpace={inline ? "nowrap" : undefined}
    >
      <Text as="span" display={inline ? "inline" : "block"} color="fg.muted">
        {timeOf(item)}
      </Text>
      <Text as="span" display={inline ? "inline" : "block"} truncate={inline}>
        <ItemTitle item={item} />
      </Text>
    </Box>
  );
}
