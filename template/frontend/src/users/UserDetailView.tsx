import { Badge, Button, DataList, Heading, Stack } from "@chakra-ui/react";
import { LuUserCheck, LuUserX } from "react-icons/lu";
import { useServerAction } from "@jwcarman/roux-web/api";
import { notify, useConfirm } from "@jwcarman/roux-web/feedback";
import { ActivityList } from "@jwcarman/roux-web/activity";
import { PageHeader, type PageHeaderProps } from "@jwcarman/roux-web/navigation";
import { changeUserStatus, userActivitiesPage, type UserDetail, type UserStatusAction } from "@jwcarman/roux-web/users";
import { roleLabel } from "./users";
import { formatDateTime } from "@jwcarman/roux-web/dates";

export interface UserDetailViewProps {
  user: UserDetail;
  /** Whether the viewer holds users.manage. */
  canManage: boolean;
  /** Whether this is the viewer's own page (they cannot deactivate themselves). */
  isSelf: boolean;
  /** The list it belongs to, as an arrow before the name: the users page. */
  back?: PageHeaderProps["back"];
}

interface StatusChange {
  action: UserStatusAction;
  /** The toast once it is done. */
  done: string;
}

/** A user: who they are, Deactivate or Reactivate for a manager, and their history. */
export function UserDetailView({ user, canManage, isSelf, back }: Readonly<UserDetailViewProps>) {
  const confirm = useConfirm();
  const active = user.status === "ACTIVE";
  const { run, pending: busy } = useServerAction<UserDetail, StatusChange>(changeUserStatus(user.id), {
    failure: ({ action }) => `Could not ${action} ${user.displayName}`,
    onSuccess: (_, { done }) => notify.success(done),
  });
  const change = (action: StatusChange["action"], done: string) => run({ action, done });

  async function onDeactivate() {
    const confirmed = await confirm({
      title: `Deactivate ${user.displayName}?`,
      message: "They won't be able to sign in.",
      confirmLabel: "Deactivate",
      destructive: true,
    });
    if (confirmed) {
      await change("deactivate", `${user.displayName} was deactivated`);
    }
  }

  return (
    <Stack gap="6">
      <PageHeader title={user.displayName} {...(back ? { back } : {})}>
        {canManage && !isSelf && active && (
          <Button variant="outline" colorPalette="red" loading={busy} onClick={onDeactivate}>
            <LuUserX aria-hidden />
            Deactivate
          </Button>
        )}
        {canManage && !active && (
          <Button
            variant="outline"
            loading={busy}
            onClick={() => change("reactivate", `${user.displayName} was reactivated`)}
          >
            <LuUserCheck aria-hidden />
            Reactivate
          </Button>
        )}
      </PageHeader>
      <DataList.Root orientation="horizontal">
        <DataList.Item>
          <DataList.ItemLabel>Email</DataList.ItemLabel>
          <DataList.ItemValue>{user.email}</DataList.ItemValue>
        </DataList.Item>
        <DataList.Item>
          <DataList.ItemLabel>Role</DataList.ItemLabel>
          <DataList.ItemValue>{roleLabel(user.role)}</DataList.ItemValue>
        </DataList.Item>
        <DataList.Item>
          <DataList.ItemLabel>Status</DataList.ItemLabel>
          <DataList.ItemValue>
            <Badge colorPalette={active ? undefined : "red"}>{active ? "Active" : "Deactivated"}</Badge>
          </DataList.ItemValue>
        </DataList.Item>
        <DataList.Item>
          <DataList.ItemLabel>Joined</DataList.ItemLabel>
          <DataList.ItemValue>
            <time dateTime={user.joinedAt}>{formatDateTime(user.joinedAt)}</time>
          </DataList.ItemValue>
        </DataList.Item>
      </DataList.Root>
      <Heading as="h3" size="md">
        History
      </Heading>
      <ActivityList aria-label="History" query={userActivitiesPage(user.id)} />
    </Stack>
  );
}
