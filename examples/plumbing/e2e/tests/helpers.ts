import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

/** The app under test, where the inbox is: roux keeps every email and text there instead of delivering it. */
export const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:8099";
export const ownerEmail =
  process.env.E2E_SUPERADMIN_EMAIL ?? "owner@example.test";
/** What the app is called until the owner renames it: cmd/server/main.go's DisplayName. */
export const appName = process.env.E2E_APP_NAME ?? "Northside Plumbing";
export const ownerName = process.env.E2E_SUPERADMIN_NAME ?? "Olive Owner";

/** An email or text in the inbox (/api/roux/inbox/messages), newest first. */
interface InboxMessage {
  id: string;
  messageId: string;
  channel: "email" | "text";
  to: string;
  subject: string;
  text: string;
  html: string;
  status: string;
}

/** The inbox's messages to the address or number, newest first. */
async function inboxTo(
  request: APIRequestContext,
  address: string,
): Promise<InboxMessage[]> {
  const response = await request.get(
    `${baseURL}/api/roux/inbox/messages?to=${encodeURIComponent(address)}`,
  );
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as InboxMessage[];
}

async function messagesTo(
  request: APIRequestContext,
  address: string,
): Promise<string[]> {
  return (await inboxTo(request, address)).map((m) => m.id);
}

const SIGN_IN_LINK = /https?:\/\/[^\s"'<>]+\/signin\/link#token=[^\s"'<>]+/;

/** The first match of the pattern in a message's text or HTML: the whole match, or group 1 if it has one. */
function findIn(message: InboxMessage, pattern: RegExp): string | undefined {
  const match = pattern.exec(`${message.text}\n${message.html}`);
  return match?.[1] ?? match?.[0];
}

/** The IDs of the messages already in the address's inbox, so a later link is known to be new. */
export async function inboxSnapshot(
  request: APIRequestContext,
  address: string,
): Promise<Set<string>> {
  return new Set(await messagesTo(request, address));
}

/** Waits for a message to the address, not in `seen`, that matches the pattern, and returns the match. */
async function nextMatch(
  request: APIRequestContext,
  address: string,
  seen: Set<string>,
  pattern: RegExp,
  what: string,
  timeout: number,
): Promise<string> {
  let found: string | undefined;
  await expect
    .poll(
      async () => {
        for (const message of await inboxTo(request, address)) {
          if (!seen.has(message.id)) {
            found = findIn(message, pattern);
            if (found) {
              return found;
            }
          }
        }
        return undefined;
      },
      { timeout, message: `${what} for ${address} in the inbox` },
    )
    .toBeTruthy();
  return found!;
}

/** Waits for a sign-in link to the address in a message not in `seen`, and returns it. */
export async function nextSignInLink(
  request: APIRequestContext,
  address: string,
  seen: Set<string>,
  timeout = 15_000,
): Promise<string> {
  return nextMatch(
    request,
    address,
    seen,
    SIGN_IN_LINK,
    "a sign-in link",
    timeout,
  );
}

/** Waits for a link to one of the customer's documents (`estimate` or `invoice`) in a message not in `seen`, and returns it. */
export async function nextCustomerLink(
  request: APIRequestContext,
  address: string,
  seen: Set<string>,
  document: "estimate" | "invoice",
  timeout = 15_000,
): Promise<string> {
  return nextMatch(
    request,
    address,
    seen,
    new RegExp(
      String.raw`https?://[^\s"'<>]+/customer/${document}/[A-Za-z0-9_-]+`,
    ),
    `a link to the ${document}`,
    timeout,
  );
}

/** Waits for a text to the number (E.164), not in `seen`, that matches the pattern, and returns the match. */
export async function nextText(
  request: APIRequestContext,
  number: string,
  seen: Set<string>,
  pattern: RegExp,
  timeout = 15_000,
): Promise<string> {
  return nextMatch(request, number, seen, pattern, "a text", timeout);
}

/**
 * Checks that every message to the address that is not in `seen` has the subject, and names the app
 * (`appName`) in its text and its HTML: roux's finished emails, not who's plain ones.
 */
export async function expectEmailsNameApp(
  request: APIRequestContext,
  address: string,
  seen: Set<string>,
  subject: string,
) {
  const messages = (await inboxTo(request, address)).filter(
    (m) => !seen.has(m.id),
  );
  expect(messages.length).toBeGreaterThan(0);
  for (const message of messages) {
    expect(message.subject).toBe(subject);
    expect(message.text).toContain(appName);
    expect(message.html).toContain(appName);
  }
}

/**
 * Reports the latest email to the address as bounced, as the provider's webhook would: the message is
 * bounced and the address suppressed, so the app refuses to email it again until it is corrected.
 */
export async function bounce(request: APIRequestContext, address: string) {
  const [latest] = await inboxTo(request, address);
  expect(latest, `an email to ${address} in the inbox`).toBeDefined();
  const response = await request.post(
    `${baseURL}/api/roux/inbox/${latest.id}/bounced`,
  );
  expect(response.ok()).toBeTruthy();
}

/** Opens an emailed link in the page, at the page's own base URL. */
export async function openLink(page: Page, link: string) {
  const url = new URL(link);
  await page.goto(url.pathname + url.search + url.hash);
}

/**
 * The start page's heading, where signing in lands unless the visitor was going somewhere: the Dashboard for
 * whoever may read estimates, Home's welcome for everyone else.
 */
const HOME_HEADING = { name: /^(Welcome|Dashboard$)/, level: 2 };

/**
 * Asks for a sign-in link on the sign-in page (already open), reads it from the inbox and opens it
 * in the same tab. Signing in lands on the start page, unless the visitor was sent to sign in from a page of
 * their own: then `landsOn` is that page's heading.
 */
export async function signInByLink(
  page: Page,
  request: APIRequestContext,
  address: string,
  landsOn: { name: string | RegExp; level: number } = HOME_HEADING,
) {
  await expect(
    page.getByRole("heading", { name: /^Sign in to /, level: 1 }),
  ).toBeVisible();
  const seen = await inboxSnapshot(request, address);
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(address);
  const ask = page.getByRole("button", { name: "Email me a link" });
  await ask.click();
  await expect(
    page.getByRole("heading", { name: "Check your email", level: 1 }),
  ).toBeVisible();
  let link: string;
  try {
    link = await nextSignInLink(request, address, seen, 5_000);
  } catch {
    // roux sends one email per address per resend interval (1s under run.sh); a request inside it
    // still answers 202 but sends nothing. Ask once more.
    await ask.click();
    link = await nextSignInLink(request, address, seen);
  }
  await openLink(page, link);
  await expect(
    page.getByRole("heading", { name: landsOn.name, level: landsOn.level }),
  ).toBeVisible();
}

/** Picks `item` from the account menu, at the foot of the sidebar. */
export async function fromAccount(page: Page, item: string) {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** Opens the Settings page from the account menu. */
export async function openSettings(page: Page) {
  await fromAccount(page, "Settings");
  await expect(
    page.getByRole("heading", { name: "Settings", level: 2 }),
  ).toBeVisible();
}

/**
 * Opens a dialog with its button and waits until it has finished opening. Typing during the open
 * animation can land in the wrong field: a dialog reopened while the last one is still animating
 * closed briefly has both mounted, and a label can point at the other's input.
 */
export async function openDialog(
  page: Page,
  button: string,
  dialogName: string,
): Promise<Locator> {
  await page.getByRole("button", { name: button }).click();
  const dialog = page.getByRole("dialog", { name: dialogName });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.evaluate((element) =>
    Promise.all(
      element.getAnimations({ subtree: true }).map((a) => a.finished),
    ),
  );
  return dialog;
}

/** Picks `option` in the Select labelled `label` inside `scope`: its list opens inside the dialog it is in. */
export async function choose(
  scope: Locator,
  label: string,
  option: string,
): Promise<void> {
  await scope.getByRole("combobox", { name: label }).click();
  await scope.getByRole("option", { name: option }).click();
}

/** The owner, signed in on `page`, invites `name` and returns the sign-in link the invitation sent. */
export async function invite(
  page: Page,
  request: APIRequestContext,
  name: string,
  email: string,
  role: "Office" | "Plumber",
): Promise<string> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Users" })
    .click();
  const seen = await inboxSnapshot(request, email);
  const dialog = await openDialog(page, "Invite user", "Invite a user");
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await dialog.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await dialog
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption({ label: role });
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Invitation sent" }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  return nextSignInLink(request, email, seen);
}
