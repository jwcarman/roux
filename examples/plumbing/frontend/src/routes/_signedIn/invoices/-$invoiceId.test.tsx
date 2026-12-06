// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { Invoice, InvoiceLineRow, PaymentRow } from "../../../contract.gen";
import { INVOICES_READ, INVOICES_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });

const draft = (changes: Partial<Invoice> = {}): Invoice => ({
  id: "i-1",
  title: "Draft invoice for job 2004",
  reference: "Draft",
  jobId: "j-1",
  jobReference: "2004",
  customerId: "c-1",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  status: "Draft",
  subtotal: usd(18900),
  tax: usd(1370),
  total: usd(20270),
  paid: usd(0),
  balance: usd(20270),
  lineCount: 1,
  sentOn: null,
  dueOn: null,
  viewedAt: null,
  delivery: null,
  deliveryNote: null,
  canResend: false,
  reissuedAsId: null,
  canEdit: true,
  canSend: true,
  canVoid: false,
  canReissue: false,
  canPay: false,
  version: 0,
  ...changes,
});
const SENT = draft({
  title: "Invoice INV-0007",
  reference: "INV-0007",
  status: "Sent",
  sentOn: "2026-12-01",
  dueOn: "2026-12-31",
  canEdit: false,
  canSend: false,
  canVoid: true,
  canPay: true,
});
const VOID = draft({ ...SENT, status: "Void", canVoid: false, canPay: false, canReissue: true });

const DRAIN: InvoiceLineRow = {
  id: "l-1",
  name: "Drain cleaning",
  description: "Clear one drain with a cable machine",
  quantity: 1,
  unitPrice: usd(18900),
  amount: usd(18900),
  taxable: true,
  canRemove: true,
};

const CHECK: PaymentRow = { id: "p-1", paidOn: "2026-12-03", method: "Check", amount: usd(5000) };

let invoice: Invoice;
let asked: { query: string; params: URLSearchParams }[];
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  invoice = draft();
  asked = [];
  sent = [];
  server.use(
    http.get("/api/queries/invoice", ({ request }) => {
      asked.push({ query: "invoice", params: new URL(request.url).searchParams });
      return HttpResponse.json(invoice);
    }),
    http.get("/api/queries/invoiceLines", ({ request }) => {
      asked.push({ query: "invoiceLines", params: new URL(request.url).searchParams });
      return HttpResponse.json(pageOf([{ ...DRAIN, canRemove: invoice.canEdit }], {}));
    }),
    http.get("/api/queries/payments", ({ request }) => {
      asked.push({ query: "payments", params: new URL(request.url).searchParams });
      return HttpResponse.json(pageOf(invoice.canPay ? [CHECK] : [], {}));
    }),
    http.get("/api/queries/priceChoices", () =>
      HttpResponse.json({ items: [{ value: "pi-1", label: "Drain cleaning ($189.00)" }] }),
    ),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "i-2" }, events: [] });
    }),
  );
});

const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;
const button = (name: string) => screen.queryByRole("button", { name });

describe("/invoices/$invoiceId", () => {
  it("shows the invoice from the path, its totals, lines and payments", async () => {
    invoice = SENT;
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ] });

    expect(await screen.findByRole("heading", { name: "Invoice INV-0007" })).toBeInTheDocument();
    expect(within(valueOf("Customer")).getByText("Dana Diaz")).toBeInTheDocument();
    expect(within(valueOf("Job")).getByText("2004")).toBeInTheDocument();
    expect(within(valueOf("Balance")).getByText("$202.70")).toBeInTheDocument();
    expect(await screen.findByText("Clear one drain with a cable machine")).toBeInTheDocument();
    expect(await screen.findByText("$50.00")).toBeInTheDocument();
    expect(asked.map(({ query, params }) => [query, params.get("id") ?? params.get("invoiceId")]).sort()).toEqual([
      ["invoice", "i-1"],
      ["invoiceLines", "i-1"],
      ["payments", "i-1"],
    ]);
  });

  it("offers a draft's send and adds, never a payment or a void", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Draft invoice for job 2004" });

    expect(button("Send to customer")).toBeInTheDocument();
    expect(button("Add service")).toBeInTheDocument();
    expect(button("Custom line")).toBeInTheDocument();
    expect(button("Record payment")).not.toBeInTheDocument();
    expect(button("Void")).not.toBeInTheDocument();
    expect(button("Reissue")).not.toBeInTheDocument();
  });

  it("offers a sent invoice's payment and void, and no more edits", async () => {
    invoice = SENT;
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Invoice INV-0007" });

    expect(button("Record payment")).toBeInTheDocument();
    expect(button("Void")).toBeInTheDocument();
    expect(button("Send to customer")).not.toBeInTheDocument();
    expect(button("Add service")).not.toBeInTheDocument();
    expect(button("Remove")).not.toBeInTheDocument();
  });

  it("sends a sent invoice again, and says when the customer viewed it", async () => {
    invoice = draft({ ...SENT, canResend: true, viewedAt: "2026-12-01T15:30:00Z" });
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Invoice INV-0007" });

    expect(within(valueOf("Viewed by customer")).getByText(/Dec 1, 2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send again" }));

    expect(await screen.findByText("Invoice sent again: the old link no longer works")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "resendInvoice", body: { id: "i-1" } }]);
  });

  it("says a draft is not yet viewed, and offers no Send again", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Draft invoice for job 2004" });

    expect(within(valueOf("Viewed by customer")).getByText("Not yet")).toBeInTheDocument();
    expect(button("Send again")).not.toBeInTheDocument();
  });

  it("sends the invoice named by the path", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Draft invoice for job 2004" });

    await userEvent.click(screen.getByRole("button", { name: "Send to customer" }));

    expect(await screen.findByText("Invoice sent")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "sendInvoice", body: { id: "i-1" } }]);
  });

  it("records a payment by check unless the owner picks another way", async () => {
    invoice = SENT;
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Invoice INV-0007" });

    await userEvent.click(screen.getByRole("button", { name: "Record payment" }));
    const dialog = await screen.findByRole("dialog", { name: "Record a payment" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Amount" }), "100");
    await userEvent.type(within(dialog).getByLabelText(/^Paid on/), "2026-12-04");
    await userEvent.click(within(dialog).getByRole("button", { name: "Record payment" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      {
        command: "recordPayment",
        body: { invoiceId: "i-1", amount: usd(10000), paidOn: "2026-12-04", method: "Check" },
      },
    ]);
  });

  it("voids the invoice named by the path once asked and confirmed", async () => {
    invoice = SENT;
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Invoice INV-0007" });

    await userEvent.click(screen.getByRole("button", { name: "Void" }));
    const asking = await screen.findByRole("alertdialog", { name: "Void this invoice?" });
    expect(sent).toEqual([]);
    await userEvent.click(within(asking).getByRole("button", { name: "Void" }));

    expect(await screen.findByText("Invoice voided")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "voidInvoice", body: { id: "i-1" } }]);
  });

  it("reissues a void invoice and opens the new draft", async () => {
    invoice = VOID;
    const { router } = renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Invoice INV-0007" });

    await userEvent.click(screen.getByRole("button", { name: "Reissue" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/invoices/i-2"));
    expect(sent).toEqual([{ command: "reissueInvoice", body: { id: "i-1" } }]);
  });

  it("adds a service from the price book to this invoice", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Draft invoice for job 2004" });

    await userEvent.click(screen.getByRole("button", { name: "Add service" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a service from the price book" });
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Service" }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "Drain cleaning ($189.00)" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add line" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      { command: "addInvoicePriceBookLine", body: { invoiceId: "i-1", priceItemId: "pi-1", quantity: 1 } },
    ]);
  });

  it("adds a custom line, taxable unless the owner says not", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    await screen.findByRole("heading", { name: "Draft invoice for job 2004" });

    await userEvent.click(screen.getByRole("button", { name: "Custom line" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a custom line" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Wax ring");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Unit price" }), "12.50");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add line" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      {
        command: "addInvoiceCustomLine",
        body: {
          invoiceId: "i-1",
          name: "Wax ring",
          description: null,
          unitPrice: usd(1250),
          quantity: 1,
          taxable: true,
        },
      },
    ]);
  });

  it("removes a line from a draft", async () => {
    renderRoute("/invoices/i-1", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    const row = (await screen.findByText("Clear one drain with a cable machine")).closest("tr") as HTMLElement;

    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Line removed")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "removeInvoiceLine", body: { id: "l-1" } }]);
  });
});
