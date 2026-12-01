// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { CustomerInvoice, InvoiceLineRow, PaymentRow } from "../../contract.gen";
import { renderRoute } from "../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });

const OVERDUE: CustomerInvoice = {
  id: "i-1",
  title: "Invoice INV-0003",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  status: "Overdue",
  sentOn: "2026-08-03",
  dueOn: "2026-09-02",
  subtotal: usd(57400),
  tax: usd(2791),
  total: usd(60191),
  paid: usd(30000),
  balance: usd(30191),
  taxRate: 7.25,
};

const DRAIN: InvoiceLineRow = {
  id: "l-1",
  name: "Drain cleaning",
  description: "Clear one drain with a cable machine",
  quantity: 1,
  unitPrice: usd(18900),
  amount: usd(18900),
  taxable: false,
  canRemove: false,
};

const CHECK: PaymentRow = { id: "p-1", paidOn: "2026-08-20", method: "Check", amount: usd(30000) };

let tokens: (string | null)[];

beforeEach(() => {
  tokens = [];
  const token = (request: Request) => tokens.push(new URL(request.url).searchParams.get("token"));
  server.use(
    http.get("/api/queries/customerInvoice", ({ request }) => {
      token(request);
      return HttpResponse.json(OVERDUE);
    }),
    http.get("/api/queries/customerInvoiceLines", ({ request }) => {
      token(request);
      return HttpResponse.json(pageOf([DRAIN], {}));
    }),
    http.get("/api/queries/customerPayments", ({ request }) => {
      token(request);
      return HttpResponse.json(pageOf([CHECK], {}));
    }),
  );
});

const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;

describe("/customer/invoice/$token", () => {
  it("shows the invoice the link opens: what is due and when, the work, and what has been paid", async () => {
    renderRoute("/customer/invoice/tok-1", { permissions: null });

    expect(await screen.findByRole("heading", { name: "Invoice INV-0003" })).toBeInTheDocument();
    expect(within(valueOf("Status")).getByText("Overdue")).toBeInTheDocument();
    expect(within(valueOf("Due")).getByText("Sep 2, 2026")).toBeInTheDocument();
    expect(within(valueOf("Balance due")).getByText("$301.91")).toBeInTheDocument();
    expect(await screen.findByText("Clear one drain with a cable machine")).toBeInTheDocument();
    expect(await screen.findByText("Check")).toBeInTheDocument();
    expect(new Set(tokens)).toEqual(new Set(["tok-1"]));
  });
});
