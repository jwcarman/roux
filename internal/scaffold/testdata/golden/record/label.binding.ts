// The label surface (label.surface.json) bound to the label lookup and the editLabel command.
import { bind } from "../surfaces";
import type { LabelSurface } from "./label.surface.gen";

/** One label, from the route's $labelId; it is edited in a dialog, a draft of the label. */
export const labelBinding = bind<LabelSurface>(({ query, draft, param, command }) => ({
  data: {
    label: query("label", { id: param("labelId") }),
    labelDraft: draft(query("label", { id: param("labelId") })),
  },
  events: {
    editLabel: command("editLabel", (label, route) => ({ ...label, id: route.labelId }), {
      onSuccess: [{ toast: "Label saved" }],
    }),
  },
}));
