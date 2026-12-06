import { Button, type ButtonProps } from "@chakra-ui/react";
import { LuUserPlus } from "react-icons/lu";
import { notify } from "@jwcarman/roux-web/feedback";
import { FormDialog, useSchemaForm } from "@jwcarman/roux-web/form";
import { givableRoles, type AppRole } from "@jwcarman/roux-web/navigation";
import { invitationSchema, inviteUser } from "@jwcarman/roux-web/users";
import { APP } from "../app.gen";
import type { Permission } from "../permissions.gen";

/** The button; it passes on what a dialog trigger gives it. */
function InviteButton(props: ButtonProps) {
  return (
    <Button alignSelf="start" {...props}>
      <LuUserPlus aria-hidden />
      Invite user
    </Button>
  );
}

/**
 * "Invite user": a button that opens the invite form in a dialog. It offers the roles in app.json
 * whose every permission the inviter (`permissions`, the session's) holds, never the owner, and stays
 * disabled when there are none. The outcome is a toast; a mistake stays in the open dialog. The
 * directory refreshes before the dialog closes.
 */
export function InviteForm({ permissions }: Readonly<{ permissions: readonly string[] }>) {
  const roles = givableRoles(APP, permissions);
  if (roles.length === 0) {
    return <InviteButton disabled />;
  }
  return <InviteDialog roles={roles} />;
}

/** The form, for one or more roles: the first one is chosen. */
function InviteDialog({ roles }: Readonly<{ roles: AppRole<Permission>[] }>) {
  const form = useSchemaForm({
    schema: invitationSchema,
    defaultValues: { name: "", email: "", role: roles[0].id },
    mutation: inviteUser,
    onSuccess: ({ linkSent }, { name, email }) => {
      if (linkSent) {
        notify.success("Invitation sent");
      } else {
        notify.error(
          `${name} was added, but the invitation email could not be sent.`,
          `Ask them to sign in from the sign-in page with ${email}.`,
        );
      }
    },
    failure: "Could not send the invitation",
  });

  return (
    <FormDialog form={form} title="Invite a user" trigger={<InviteButton />} submitLabel="Send invitation">
      <form.AppField name="name">{(f) => <f.InputField label="Name" />}</form.AppField>
      <form.AppField name="email">{(f) => <f.InputField label="Email" type="email" />}</form.AppField>
      <form.AppField name="role">
        {(f) => (
          <f.SelectField
            label="Role"
            options={roles.map((role) => role.id)}
            labels={Object.fromEntries(roles.map((role) => [role.id, role.name]))}
          />
        )}
      </form.AppField>
    </FormDialog>
  );
}
