import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PublicFrame } from "@jwcarman/roux-web/navigation";
import { useShellTheme } from "@jwcarman/roux-web/theme";
import { Logo } from "../shell/Logo";

/**
 * The pages a customer opens from a link we emailed them: no sign-in, in the business's name and
 * look, with a Print button. The link's token is in the page's path, and every query sends it.
 */
export const Route = createFileRoute("/customer")({ component: CustomerFrame });

function CustomerFrame() {
  const appName = useShellTheme().shown.appName;
  return (
    <PublicFrame appName={appName} logo={<Logo />}>
      <Outlet />
    </PublicFrame>
  );
}
