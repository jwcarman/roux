// The estimates surface (estimates.surface.json): every estimate, newest number first, by status and a search.
import { bind } from "../surfaces";
import type { EstimatesSurfaceData, EstimatesSurfaceEvents } from "./estimates.surface.gen";

const FIRST_ARGS = { search: "", status: "", pageIndex: 0, sortBy: "NUMBER", sortDirection: "DESC" };

/** Every estimate, the newest first; one is started from its customer's page. */
export const estimatesBinding = bind<EstimatesSurfaceData, EstimatesSurfaceEvents>(({ d, query, local }) => ({
  data: {
    estimates: query("estimates", {
      search: d.estimatesArgs.search,
      status: d.estimatesArgs.status,
      pageIndex: d.estimatesArgs.pageIndex,
      sortBy: d.estimatesArgs.sortBy,
      sortDirection: d.estimatesArgs.sortDirection,
    }),
    estimatesArgs: local(FIRST_ARGS),
  },
  events: {},
}));
