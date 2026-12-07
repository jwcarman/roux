// The label surface (label.surface.json) bound to the label lookup and the editLabel command.
import { bind } from "../surfaces";
import type { LabelSurface } from "./label.surface.gen";

/** One label, from the route's $labelId; it is edited in a dialog, a draft of the label. */
export const labelBinding = bind<LabelSurface>(({ d, query, draft, param, command }) => ({
  data: {
    labelId: param("labelId"),
    label: query("label", { id: d.labelId }),
    labelDraft: draft(query("label", { id: d.labelId })),
  },
  events: {
    editLabel: command("editLabel", (label) => label, {
      onSuccess: [{ toast: "Label saved" }],
    }),
  },
}));
