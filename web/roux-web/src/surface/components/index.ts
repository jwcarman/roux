// The roux catalog's renderer: a2ui-chakra's components, a2ui-chakra-charts' BarChart, and roux's own seven.
import { createChakraCatalog } from "@jwcarman/a2ui-chakra";
import { chartsUi } from "@jwcarman/a2ui-chakra-charts";
import { rouxCatalog } from "../../a2ui";
import { calendarComponents } from "./calendar";
import { dataComponents } from "./data";
import { dialogComponents } from "./dialog";
import { filterComponents } from "./filter";
import { pageHeaderComponents } from "./pageHeader";

export const surfaceComponents = createChakraCatalog(rouxCatalog.definition, [
  { ...chartsUi, implementations: chartsUi.implementations.filter((impl) => impl.name === "BarChart") },
  {
    name: "roux",
    implementations: [
      ...pageHeaderComponents,
      ...dataComponents,
      ...dialogComponents,
      ...filterComponents,
      ...calendarComponents,
    ],
  },
]);
