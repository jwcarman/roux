// The week surface (week.surface.json) bound to the items query: the Calendar's range, whose items, and the date and
// view kept in the URL so a link or a refresh opens the same days.
import { bind } from "../surfaces";
import type { WeekSurfaceData, WeekSurfaceEvents } from "./week.surface.gen";

export const weekBinding = bind<WeekSurfaceData, WeekSurfaceEvents>(({ d, query, local, url }) => ({
  data: {
    items: query("items", { from: d.itemsArgs.from, to: d.itemsArgs.to, assignee: d.whose }),
    itemsArgs: local({ from: "", to: "" }),
    week: url("week", ""),
    view: url("view", "week"),
    whose: url("whose", "anyone"),
  },
  events: {},
}));
