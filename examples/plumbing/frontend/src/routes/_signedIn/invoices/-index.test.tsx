// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { InvoiceRow, ReadyJobRow } from "../../../contract.gen";
import { INVOICES_READ, INVOICES_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ROW: InvoiceRow = {
  id: "i-1",
  reference: "INV-0007",
  jobReference: "2004",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  status: "Overdue",
  total: { minorUnits: 35496, currency: "USD" },
  balance: { minorUnits: 20000, currency: "USD" },
  dueOn: "2026-11-30",
  version: 2,
};

const READY: ReadyJobRow = {
  id: "j-1",
  reference: "2009",
  customerName: "Priya Shah",
  propertyLabel: "77 Birch Rd, Dublin",
  work: "Toilet rebuild, 2 × Service call",
  doneAt: "2026-12-01T19:30:00Z",
};

let asked: URLSearchParams[];
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  asked = [];
  sent = [];
  server.use(
    http.get("/api/queries/invoices", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf([ROW], {}));
    }),
    http.get("/api/queries/readyToInvoice", () => HttpResponse.json(pageOf([READY], {}))),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "i-9" }, events: [] });
    }),
    http.get("/api/queries/invoice", () => HttpResponse.json({})),
    http.get("/api/queries/invoiceLines", () => HttpResponse.json(pageOf([], {}))),
    http.get("/api/queries/payments", () => HttpResponse.json(pageOf([], {}))),
    http.get("/api/queries/priceChoices", () => HttpResponse.json({ items: [] })),
  );
});

describe("/invoices", () => {
  it("lists the jobs to bill, then every invoice, the newest number first", async () => {
    renderRoute("/invoices", { permissions: [INVOICES_READ] });

    expect(await screen.findByText("Toilet rebuild, 2 × Service call")).toBeInTheDocument();
    const row = (await screen.findByText("INV-0007")).closest("tr") as HTMLElement;
    expect(within(row).getByText("$200.00")).toBeInTheDocument();
    expect(within(row).getByText("Overdue")).toBeInTheDocument();
    expect(Object.fromEntries(asked[0])).toMatchObject({ sortBy: "NUMBER", sortDirection: "DESC" });
  });

  it("asks for the overdue ones when their chip is picked", async () => {
    renderRoute("/invoices", { permissions: [INVOICES_READ] });
    await screen.findByText("INV-0007");

    await userEvent.click(screen.getByRole("button", { name: "Overdue" }));

    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("overdue"));
  });

  it("makes a done job's invoice and opens it", async () => {
    const { router } = renderRoute("/invoices", { permissions: [INVOICES_READ, INVOICES_WRITE] });
    const row = (await screen.findByText("Toilet rebuild, 2 × Service call")).closest("tr") as HTMLElement;

    await userEvent.click(within(row).getByRole("button", { name: "Make invoice" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/invoices/i-9"));
    expect(sent).toEqual([{ command: "createInvoice", body: { jobId: "j-1" } }]);
  });

  it("opens an invoice on a click on its row", async () => {
    const { router } = renderRoute("/invoices", { permissions: [INVOICES_READ] });

    await userEvent.click(await screen.findByText("INV-0007"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/invoices/i-1"));
  });
});
