// One item as every view draws it: its time (or All day), its title, a link to its page when it has one, and its
// tone's colour.
import { Box, Link as ChakraLink, Text } from "@chakra-ui/react";
import { Link as RouterLink } from "@tanstack/react-router";
import { formatTime } from "../dates/format";
import { TONES, type Tone } from "../surface/components/component";

/** An item, as the Calendar's adapter makes it from a row. `time` is `HH:mm` (or with seconds), null for all day. */
export type CalendarItemOf = {
  id: string;
  day: string;
  time: string | null;
  title: string;
  tone?: Tone;
  to?: { to: string; params: Record<string, string> };
};

/** The time an item shows, in the organization's locale (`9:00 AM`, `09:00`), or All day. */
export const timeOf = (item: CalendarItemOf): string => (item.time === null ? "All day" : formatTime(item.time));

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
 * How a view draws an item: `block`, its time above its title, which wraps (Day, Work week and Week, stacked); `line`,
 * both on one line (a month's cell); `cell`, its time above its title cut to one line (an hour of the time grid);
 * `title`, its title alone (the time grid's all-day strip, which says All day once).
 */
export type ItemForm = "block" | "line" | "cell" | "title";

/** An item's padding above and below, by form: a line in a month cell has none to spare. */
const PADDING: Partial<Record<ItemForm, string>> = { block: "1", cell: "0.5", title: "0.5" };

/** An item as a small block coloured by its tone, or by the theme's palette when it has none, drawn in `form`. */
export function CalendarItem({ item, form }: Readonly<{ item: CalendarItemOf; form: ItemForm }>) {
  const line = form === "line";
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
      py={PADDING[form]}
      textStyle="xs"
      display={line ? "flex" : "block"}
      gap="1"
      overflow="hidden"
      whiteSpace={line ? "nowrap" : undefined}
    >
      {form !== "title" && (
        <Text as="span" display={line ? "inline" : "block"} color="fg.muted">
          {timeOf(item)}
        </Text>
      )}
      <Text as="span" display={line ? "inline" : "block"} truncate={form !== "block"}>
        <ItemTitle item={item} />
      </Text>
    </Box>
  );
}
