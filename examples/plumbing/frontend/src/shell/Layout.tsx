import { Outlet, useRouterState } from "@tanstack/react-router";
import { LuLogOut, LuSettings } from "react-icons/lu";
import {
  AccountMenu,
  AccountMenuItem,
  AccountMenuLink,
  AccountMenuSeparator,
  AppShell,
  type AccountLayout,
} from "@jwcarman/roux-web/navigation";
import { SignInFrame } from "@jwcarman/roux-web/signin";
import { ColorModeButton, ColorModeSwitch, useShellTheme } from "@jwcarman/roux-web/theme";
import { APP } from "../app.gen";
import { Logo } from "./Logo";
import { useSession } from "@jwcarman/roux-web/session";

/**
 * The app's frame. Signed in: roux's `AppShell` (a sidebar, an icon rail and a drawer) with this
 * app's account area. Signed out: roux's `SignInFrame`, a card centred on the page, with the mode
 * switch in the corner. A customer's page (`/customer/...`, opened from a link we emailed) draws its
 * own frame, the same whoever is signed in.
 */
export function Layout() {
  const { me } = useSession();
  const appName = useShellTheme().shown.appName;
  const customerPage = useRouterState({ select: (state) => state.location.pathname.startsWith("/customer/") });

  if (customerPage) {
    return <Outlet />;
  }

  if (!me) {
    return (
      <SignInFrame tools={<ColorModeButton />}>
        <Outlet />
      </SignInFrame>
    );
  }

  return (
    <AppShell app={APP} permissions={me.permissions} appName={appName} logo={<Logo />} account={accountArea}>
      <Outlet />
    </AppShell>
  );
}

/** The shell's account area: drawn as a component of its own, so its hooks are its own. */
function accountArea(layout: AccountLayout) {
  return <Account {...layout} />;
}

/** Who is signed in, as roux's account menu: their settings, dark mode and signing out. */
function Account({ compact, close }: AccountLayout) {
  const { profile, signOut } = useSession();

  // Signing out ends the session, and the guards then send the caller to sign in.
  return (
    <AccountMenu name={profile?.displayName} email={profile?.email} compact={compact}>
      <AccountMenuLink to="/settings" icon={LuSettings} onNavigate={close}>
        Settings
      </AccountMenuLink>
      <ColorModeSwitch />
      <AccountMenuSeparator />
      <AccountMenuItem icon={LuLogOut} onSelect={() => void signOut()}>
        Sign out
      </AccountMenuItem>
    </AccountMenu>
  );
}
