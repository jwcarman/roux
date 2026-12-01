// The labels surface (labels.surface.json) bound to the labels query and the addLabel command.
import { bind } from "../surfaces";
import type { LabelsSurfaceData, LabelsSurfaceEvents } from "./labels.surface.gen";

/** The list's first page, in its default order. */
const FIRST_ARGS = { search: "", pageIndex: 0, sortBy: "NAME", sortDirection: "ASC" };
/** The add form before anything is typed. */
const EMPTY = { name: "", colour: "" };

/** The labels, a page at a time; a label is added in a dialog. */
export const labelsBinding = bind<LabelsSurfaceData, LabelsSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    labels: query("labels", {
      search: d.labelsArgs.search,
      pageIndex: d.labelsArgs.pageIndex,
      sortBy: d.labelsArgs.sortBy,
      sortDirection: d.labelsArgs.sortDirection,
    }),
    labelsArgs: local(FIRST_ARGS),
    draft: local(EMPTY),
  },
  events: {
    addLabel: command("addLabel", (label) => label, {
      onSuccess: [{ reset: d.draft }, { toast: "Label added" }],
    }),
  },
}));
