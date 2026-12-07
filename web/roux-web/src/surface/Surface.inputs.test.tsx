// @vitest-environment jsdom
// a2ui-chakra's inputs inside a live <Surface>: what each sends to a command, how a refused field shows, and the
// organization's time zone and currency.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { SurfaceJson } from "../a2ui";
import { toaster } from "../feedback/toaster";
import { email, money, moment, phone } from "../form/rules";
import { setOrganization, testOrganization } from "../organization";
import { invalidFields } from "../testing/problems";
import { renderWithProviders } from "../testing/render";
import { server } from "../testing/server";
import { surfaces, type Binding } from "./bind";
import { Surface } from "./Surface";
import type { Shaped } from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });

const schemas = {
  addContact: z.object({ email: email(), phone: phone(), deposit: money(), at: moment() }),
};
const contract = {
  queries: {},
  commands: { addContact: { emits: ["ContactAdded"], input: schemas.addContact } },
} as const;
type Contact = { email: string; phone: string; deposit: unknown; at: string };
interface Commands {
  addContact: { input: Contact; result: null; emits: ["ContactAdded"] };
}
interface Data {
  draft: Contact;
}
interface Events {
  addContact: Contact;
}

const SENDS = {
  email: at("/draft/email"),
  phone: at("/draft/phone"),
  deposit: at("/draft/deposit"),
  at: at("/draft/at"),
};

/** A Form adding a contact, on the page or inside a Dialog. */
function contactSurface(inDialog: boolean): SurfaceJson {
  return {
    id: "contacts",
    data: {},
    components: [
      { id: "root", component: "Column", children: [inDialog ? "adding" : "form"] },
      { id: "adding", component: "Dialog", label: "New contact", title: "Add a contact", children: ["form"] },
      { id: "form", component: "Form", child: "fields", submit: "save", actions: ["save"] },
      { id: "fields", component: "Column", children: ["email", "phone", "deposit", "when"] },
      { id: "email", component: "TextField", label: "Email", type: "email", value: at("/draft/email") },
      { id: "phone", component: "TextField", label: "Phone", type: "tel", value: at("/draft/phone") },
      { id: "deposit", component: "MoneyInput", label: "Deposit", value: at("/draft/deposit") },
      { id: "when", component: "DateTimeInput", label: "When", type: "datetime", value: at("/draft/at") },
      { id: "save", component: "Button", label: "Save", action: { event: { name: "addContact", context: SENDS } } },
    ].filter((c) => inDialog || c.id !== "adding"),
  };
}

function binding(draft: Partial<Contact> = {}): Binding {
  return surfaces<Record<string, never>, Commands>(contract).bind<Shaped<Data, Events>>(({ local, command }) => ({
    data: {
      draft: local({ email: "", phone: "", deposit: null, at: "2026-11-30T14:30:00.000Z", ...draft }),
    },
    events: { addContact: command("addContact", (contact) => contact) },
  }));
}

/** Records each addContact body, answering each with `answer`. */
function answerAdd(answer: () => Response = () => HttpResponse.json({ result: null, events: [] })) {
  const sent: Record<string, unknown>[] = [];
  server.use(
    http.post("/api/commands/addContact", async ({ request }) => {
      sent.push((await request.json()) as Record<string, unknown>);
      return answer();
    }),
  );
  return sent;
}

const field = (name: string) => screen.getByLabelText(name, { exact: false });

describe("a2ui-chakra's inputs in a surface", () => {
  beforeEach(() => {
    document.cookie = "XSRF-TOKEN=t";
    setOrganization(testOrganization({ timeZone: "Asia/Tokyo" }));
  });
  afterEach(() => act(() => toaster.remove()));

  it("sendsAnAmountTypedIntoAMoneyInputAsMoneyInTheOrganizationsCurrency", async () => {
    // Not USD, so the amount's currency is shown to be the organization's.
    setOrganization(testOrganization({ currency: "EUR" }));
    const sent = answerAdd();
    renderWithProviders(
      <Surface surface={contactSurface(false)} binding={binding({ email: "a@b.co", phone: "614-555-0142" })} />,
    );
    await userEvent.type(await screen.findByLabelText("Deposit", { exact: false }), "150");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].deposit).toEqual({ minorUnits: 15000, currency: "EUR" });
  });

  it("drawsASurfaceWithoutMoneyForAnOrganizationWithNoCurrency", async () => {
    setOrganization(testOrganization({ timeZone: "Asia/Tokyo", currency: null, fractionDigits: null }));
    const plain: SurfaceJson = {
      id: "contacts",
      data: {},
      components: [{ id: "root", component: "TextField", label: "Email", value: at("/draft/email") }],
    };
    renderWithProviders(<Surface surface={plain} binding={binding({ email: "a@b.co" })} />);
    expect(await screen.findByLabelText("Email", { exact: false })).toHaveValue("a@b.co");
  });

  it("sendsAPhoneNumberAsItsInternationalForm", async () => {
    const sent = answerAdd();
    renderWithProviders(<Surface surface={contactSurface(false)} binding={binding({ email: "a@b.co" })} />);
    await userEvent.type(await screen.findByLabelText("Deposit", { exact: false }), "1");
    await userEvent.type(field("Phone"), "614-555-0142");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].phone).toBe("+16145550142");
  });

  it("showsTheServersMessageUnderItsFieldInADialogUntilItIsEdited", async () => {
    answerAdd(() => invalidFields({ email: "Already a contact" }));
    renderWithProviders(
      <Surface surface={contactSurface(true)} binding={binding({ email: "a@b.co", phone: "614-555-0142" })} />,
    );
    await userEvent.click(await screen.findByRole("button", { name: "New contact" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a contact" });
    await userEvent.type(within(dialog).getByLabelText("Deposit", { exact: false }), "5");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Already a contact")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Email", { exact: false }), "m");
    await waitFor(() => expect(within(dialog).queryByText("Already a contact")).toBeNull());
  });

  it("showsAndWritesAMomentInTheOrganizationsTimeZone", async () => {
    const sent = answerAdd();
    renderWithProviders(
      <Surface surface={contactSurface(false)} binding={binding({ email: "a@b.co", phone: "614-555-0142" })} />,
    );
    const when = await screen.findByLabelText<HTMLInputElement>("When", { exact: false });
    // 14:30 UTC is 23:30 in Tokyo, whatever the machine's own zone.
    expect(when.value).toContain("23:30");
    fireEvent.change(when, { target: { value: when.value.replace("23:30", "10:00") } });
    await userEvent.type(field("Deposit"), "1");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].at).toBe("2026-11-30T01:00:00.000Z");
  });
});
