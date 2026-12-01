import { createFileRoute } from "@tanstack/react-router";
import { Surface } from "@jwcarman/roux-web/surface";
import surface from "../../estimates/customerEstimate.surface.json";
import { customerEstimateBinding } from "../../estimates/customerEstimate.binding";

export const Route = createFileRoute("/customer/estimate/$token")({
  component: () => <Surface surface={surface} binding={customerEstimateBinding} />,
});
