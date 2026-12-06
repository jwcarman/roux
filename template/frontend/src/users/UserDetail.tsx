import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useMe } from "../routes/_signedIn";
import { USERS_MANAGE } from "../permissions.gen";
import { userQuery } from "@jwcarman/roux-web/users";
import { UserDetailView } from "./UserDetailView";

const route = getRouteApi("/_signedIn/users/$userId");

/** /users/$userId: the loader has fetched the user, so this renders with data at once. */
export function UserDetail() {
  const { userId } = route.useParams();
  const { data: user } = useSuspenseQuery(userQuery(userId));
  const me = useMe();
  return (
    <UserDetailView
      user={user}
      canManage={me.permissions.includes(USERS_MANAGE)}
      isSelf={me.identityId === user.id}
      back={{ to: "/users", label: "All users" }}
    />
  );
}
