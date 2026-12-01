// The customer's estimate (customerEstimate.surface.json), opened by the link its email carries, with no sign-in:
// the route's $token is the link's, and every query and command sends it.
import { bind } from "../surfaces";
import type { CustomerEstimateSurfaceData, CustomerEstimateSurfaceEvents } from "./customerEstimate.surface.gen";

const FIRST_LINES = { pageIndex: 0, sortBy: "POSITION", sortDirection: "ASC" };

/** A customer's estimate: what the work is and costs, accepted by typing their name, or declined. */
export const customerEstimateBinding = bind<CustomerEstimateSurfaceData, CustomerEstimateSurfaceEvents>(
  ({ d, query, local, param, command }) => ({
    data: {
      estimate: query("customerEstimate", { token: param("token") }),
      lines: query("customerEstimateLines", {
        token: param("token"),
        pageIndex: d.linesArgs.pageIndex,
        sortBy: d.linesArgs.sortBy,
        sortDirection: d.linesArgs.sortDirection,
      }),
      linesArgs: local(FIRST_LINES),
      acceptDraft: local({ signedBy: "" }),
      declineDraft: local({ reason: "" }),
    },
    events: {
      customerAcceptEstimate: command(
        "customerAcceptEstimate",
        (acceptance, route) => ({ ...acceptance, token: route.token }),
        { onSuccess: [{ reset: d.acceptDraft }, { toast: "Thank you: the estimate is accepted" }] },
      ),
      customerDeclineEstimate: command(
        "customerDeclineEstimate",
        (decline, route) => ({ ...decline, token: route.token }),
        { onSuccess: [{ reset: d.declineDraft }, { toast: "The estimate is declined" }] },
      ),
    },
  }),
);
