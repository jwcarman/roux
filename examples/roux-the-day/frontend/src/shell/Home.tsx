import { Stack, Text } from "@chakra-ui/react";
import { PageHeader } from "@jwcarman/roux-web/navigation";
import { useShellTheme } from "@jwcarman/roux-web/theme";
import { useSession } from "@jwcarman/roux-web/session";

/**
 * The page the app opens on: a welcome, and nothing else yet. It is the blank page to start from;
 * the sidebar already leads everywhere else.
 */
export function Home() {
  const { profile } = useSession();
  const appName = useShellTheme().shown.appName;

  return (
    <Stack gap="2">
      <PageHeader title={profile ? `Welcome, ${profile.displayName}` : "Welcome"} />
      <Text color="fg.muted">You're signed in to {appName}.</Text>
    </Stack>
  );
}
