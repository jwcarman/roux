// Which hour's row of the time grid an item sits in.

/**
 * `items` by the hour they start in, 0 to 23, read from the first two digits of `time` (`09:30`, `09:30:00`); an item
 * with no time is all day and in no hour. Items keep their order within an hour.
 */
export function byHour<T>(items: readonly T[], time: (item: T) => string | null | undefined): Map<number, T[]> {
  const hours = new Map<number, T[]>();
  for (const item of items) {
    const at = time(item);
    if (at == null) continue;
    const hour = Number(at.slice(0, 2));
    hours.set(hour, [...(hours.get(hour) ?? []), item]);
  }
  return hours;
}
