// Which hour's row of the time grid an item sits in.

/** `HH:mm`, seconds or not, the hour 00 to 23. */
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d/;

/**
 * The hour an `HH:mm` time starts in, 0 to 23; none for no time, or anything else (`9:00`, `25:00`), whose item the
 * grid shows all day rather than lose.
 */
export function hourOf(time: string | null | undefined): number | undefined {
  const match = HH_MM.exec(String(time));
  return match ? Number(match[1]) : undefined;
}

/**
 * `items` by the hour they start in, 0 to 23; an item with no time, or one {@link hourOf} can't read, is in no hour.
 * Items keep their order within an hour.
 */
export function byHour<T>(items: readonly T[], time: (item: T) => string | null | undefined): Map<number, T[]> {
  const hours = new Map<number, T[]>();
  for (const item of items) {
    const hour = hourOf(time(item));
    if (hour === undefined) continue;
    hours.set(hour, [...(hours.get(hour) ?? []), item]);
  }
  return hours;
}
