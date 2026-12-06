import { createFileRoute, redirect } from "@tanstack/react-router";
import { startFor } from "@jwcarman/roux-web/navigation";
import { APP } from "../../app.gen";
import { Home } from "../../shell/Home";

export const Route = createFileRoute("/_signedIn/")({
  // Opening the app goes to the caller's role's start page (app.json), when it is another page.
  // A guard that sent the caller to Home says so in the history state (see guards.ts).
  beforeLoad: ({ context, location }) => {
    const to = startFor(APP, context.me.role, location.state);
    if (to) {
      redirect({ to, throw: true });
    }
  },
  component: Home,
});
