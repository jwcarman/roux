// The estimate surface (estimate.surface.json): one estimate, from the route's $estimateId, its lines and totals,
// and what may be done with it now (the server's canEdit, canSend, canDecide).
import { bind } from "../surfaces";
import type { EstimateSurface } from "./estimate.surface.gen";

const FIRST_LINES = { pageIndex: 0, sortBy: "POSITION", sortDirection: "ASC" };
const NO_SERVICE = { priceItemId: "", quantity: 1 };
const NO_CUSTOM = { name: "", description: "", unitPrice: null, quantity: 1, taxable: true };

/** An estimate's page: lines added from the price book or by hand, removed while a draft; sent, then decided. */
export const estimateBinding = bind<EstimateSurface>(({ d, query, local, param, command }) => ({
  data: {
    estimateId: param("estimateId"),
    estimate: query("estimate", { id: d.estimateId }),
    lines: query("estimateLines", {
      estimateId: d.estimateId,
      pageIndex: d.linesArgs.pageIndex,
      sortBy: d.linesArgs.sortBy,
      sortDirection: d.linesArgs.sortDirection,
    }),
    linesArgs: local(FIRST_LINES),
    priceChoices: query("priceChoices"),
    serviceDraft: local(NO_SERVICE),
    customDraft: local(NO_CUSTOM),
  },
  events: {
    addPriceBookLine: command("addPriceBookLine", (line) => line, {
      onSuccess: [{ reset: d.serviceDraft }, { toast: "Line added" }],
    }),
    addCustomLine: command("addCustomLine", (line) => line, {
      onSuccess: [{ reset: d.customDraft }, { toast: "Line added" }],
    }),
    removeLine: command("removeLine", (line) => line, { onSuccess: [{ toast: "Line removed" }] }),
    sendEstimate: command("sendEstimate", (context) => context, {
      onSuccess: [{ toast: "Estimate sent" }],
    }),
    resendEstimate: command("resendEstimate", (context) => context, {
      onSuccess: [{ toast: "Estimate sent again: the old link no longer works" }],
    }),
    acceptEstimate: command("acceptEstimate", (context) => context, {
      onSuccess: [{ toast: "Estimate accepted" }],
    }),
    declineEstimate: command("declineEstimate", (context) => ({ ...context, reason: null }), {
      onSuccess: [{ toast: "Estimate declined" }],
    }),
  },
}));
