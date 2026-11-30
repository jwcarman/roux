import { describe, expect, it } from "vitest";
import { byHour } from "./hours";

type Item = { title: string; t: string | null };
const hours = (items: Item[]) =>
  Object.fromEntries([...byHour(items, (i) => i.t)].map(([hour, list]) => [hour, list.map((i) => i.title)]));

describe("byHour", () => {
  it("puts items that start in one hour together, in the order given", () => {
    expect(
      hours([
        { title: "a", t: "09:00" },
        { title: "b", t: "09:30" },
        { title: "c", t: "13:15" },
      ]),
    ).toEqual({ 9: ["a", "b"], 13: ["c"] });
  });

  it("takes the hour from the first two digits, seconds or not", () => {
    expect(
      hours([
        { title: "late", t: "23:59:30" },
        { title: "early", t: "00:05" },
      ]),
    ).toEqual({
      0: ["early"],
      23: ["late"],
    });
  });

  it("leaves out an item with no time", () => {
    expect(hours([{ title: "all day", t: null }])).toEqual({});
  });
});
