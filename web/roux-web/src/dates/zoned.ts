// An instant and a wall clock's date and time in a time zone, both ways: a datetime-local input's value is a wall time
// (`2026-11-30T09:30`), and roux reads it as the organization's, not the browser's.

const partsIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function wallParts(ms: number, timeZone: string): Record<string, string> {
  return Object.fromEntries(
    partsIn(timeZone)
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
}

/** An instant (ISO) as the wall time in `timeZone`, to the minute: `2026-11-30T09:30`. */
export function wallTimeOf(iso: string, timeZone: string): string {
  const p = wallParts(Date.parse(iso), timeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** How far `timeZone`'s wall clock is ahead of UTC at the instant `ms` (a whole minute), in milliseconds. */
function offsetAt(ms: number, timeZone: string): number {
  const p = wallParts(ms, timeZone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms;
}

/**
 * The instant a wall time (`2026-11-30T09:30`) is in `timeZone`, as ISO (`2026-11-30T14:30:00.000Z`). The offset is
 * read twice: once at the wall time taken as UTC, then at the instant that gives, which is right across a change of
 * the clocks. A wall time the clocks skip reads as the hour after; one they repeat, as its first.
 */
export function instantOf(wall: string, timeZone: string): string {
  const [day, time] = wall.split("T");
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, date, hour, minute);
  const first = guess - offsetAt(guess, timeZone);
  return new Date(guess - offsetAt(first, timeZone)).toISOString();
}
