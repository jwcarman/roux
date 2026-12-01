// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { Estimate, EstimateLineRow } from "../../../contract.gen";
import { ESTIMATES_READ, ESTIMATES_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });

const draft = (changes: Partial<Estimate> = {}): Estimate => ({
  id: "e-1",
  number: 1001,
  title: "Estimate 1001",
  customerId: "c-1",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  status: "Draft",
  subtotal: usd(18900),
  tax: usd(1134),
  total: usd(20034),
  taxRate: 0.06,
  lineCount: 1,
  expiresOn: null,
  declineReason: null,
  signedBy: null,
  viewedAt: null,
  delivery: null,
  deliveryWarning: null,
  deliveryFailure: null,
  canResend: false,
  canEdit: true,
  canSend: true,
  canDecide: false,
  version: 0,
  ...changes,
});
const SENT = draft({ status: "Sent", expiresOn: "2026-12-31", canEdit: false, canSend: false, canDecide: true });

const DRAIN: EstimateLineRow = {
  id: "l-1",
  name: "Drain cleaning",
  description: "Clear one drain with a cable machine",
  quantity: 1,
  unitPrice: usd(18900),
  amount: usd(18900),
  taxable: true,
  canRemove: true,
};

let estimate: Estimate;
let asked: { query: string; params: URLSearchParams }[];
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  estimate = draft();
  asked = [];
  sent = [];
  server.use(
    http.get("/api/queries/estimate", ({ request }) => {
      asked.push({ query: "estimate", params: new URL(request.url).searchParams });
      return HttpResponse.json(estimate);
    }),
    http.get("/api/queries/estimateLines", ({ request }) => {
      asked.push({ query: "estimateLines", params: new URL(request.url).searchParams });
      return HttpResponse.json(pageOf([{ ...DRAIN, canRemove: estimate.canEdit }], {}));
    }),
    http.get("/api/queries/priceChoices", () =>
      HttpResponse.json({ items: [{ value: "pi-1", label: "Drain cleaning ($189.00)" }] }),
    ),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "l-2" }, events: [] });
    }),
  );
});

const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;
const button = (name: string) => screen.queryByRole("button", { name });

describe("/estimates/$estimateId", () => {
  it("shows the estimate from the path, its totals and its lines", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ] });

    expect(await screen.findByRole("heading", { name: "Estimate 1001" })).toBeInTheDocument();
    expect(within(valueOf("Customer")).getByText("Dana Diaz")).toBeInTheDocument();
    expect(within(valueOf("Total")).getByText("$200.34")).toBeInTheDocument();
    expect(await screen.findByText("Clear one drain with a cable machine")).toBeInTheDocument();
    expect(asked.map(({ query, params }) => [query, params.get("id") ?? params.get("estimateId")])).toEqual([
      ["estimate", "e-1"],
      ["estimateLines", "e-1"],
    ]);
  });

  it("offers a draft's send and adds, never accept or decline", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(button("Send to customer")).toBeInTheDocument();
    expect(button("Add service")).toBeInTheDocument();
    expect(button("Accept")).not.toBeInTheDocument();
    expect(button("Decline")).not.toBeInTheDocument();
  });

  it("offers a sent estimate's accept and decline, and no more edits", async () => {
    estimate = SENT;
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(button("Accept")).toBeInTheDocument();
    expect(button("Decline")).toBeInTheDocument();
    expect(button("Send to customer")).not.toBeInTheDocument();
    expect(button("Add service")).not.toBeInTheDocument();
    expect(button("Custom line")).not.toBeInTheDocument();
    expect(button("Remove")).not.toBeInTheDocument();
  });

  it("sends the estimate named by the path", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    await userEvent.click(screen.getByRole("button", { name: "Send to customer" }));

    expect(await screen.findByText("Estimate sent")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "sendEstimate", body: { id: "e-1" } }]);
  });

  it("sends a sent estimate again, and says when the customer viewed it and who accepted it", async () => {
    estimate = draft({
      status: "Accepted",
      canEdit: false,
      canSend: false,
      canResend: true,
      viewedAt: "2026-12-01T15:30:00Z",
      signedBy: "Priya Shah",
    });
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(within(valueOf("Viewed by customer")).getByText(/Dec 1, 2026/)).toBeInTheDocument();
    expect(within(valueOf("Accepted by")).getByText("Priya Shah")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send again" }));

    expect(await screen.findByText("Estimate sent again: the old link no longer works")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "resendEstimate", body: { id: "e-1" } }]);
  });

  it("says whether a sent estimate reached the customer, and why not", async () => {
    estimate = draft({
      status: "Sent",
      canEdit: false,
      canSend: false,
      canResend: true,
      delivery: "Not delivered",
      deliveryFailure: "Email to dana@example.com bounced",
    });
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(within(valueOf("Delivery")).getByText("Not delivered")).toBeInTheDocument();
    expect(within(valueOf("Why not delivered")).getByText("Email to dana@example.com bounced")).toBeInTheDocument();
    expect(screen.queryByText("Delivery note")).not.toBeInTheDocument();
  });

  it("shows no delivery for a draft", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(screen.queryByText("Delivery")).not.toBeInTheDocument();
  });

  it("says why the customer declined", async () => {
    estimate = draft({ status: "Declined", canEdit: false, canSend: false, declineReason: "Too dear" });
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(within(valueOf("Why declined")).getByText("Too dear")).toBeInTheDocument();
  });

  it("says a draft is not yet viewed, and offers no Send again or Accepted by", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    expect(within(valueOf("Viewed by customer")).getByText("Not yet")).toBeInTheDocument();
    expect(screen.queryByText("Accepted by")).not.toBeInTheDocument();
    expect(button("Send again")).not.toBeInTheDocument();
  });

  it("accepts the estimate named by the path", async () => {
    estimate = SENT;
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    await userEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(await screen.findByText("Estimate accepted")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "acceptEstimate", body: { id: "e-1" } }]);
  });

  it("declines with no reason", async () => {
    estimate = SENT;
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    await userEvent.click(screen.getByRole("button", { name: "Decline" }));

    expect(await screen.findByText("Estimate declined")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "declineEstimate", body: { id: "e-1", reason: null } }]);
  });

  it("adds a service from the price book to this estimate", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    await userEvent.click(screen.getByRole("button", { name: "Add service" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a service from the price book" });
    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Service" }),
      await within(dialog).findByRole("option", { name: "Drain cleaning ($189.00)" }),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Add line" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      { command: "addPriceBookLine", body: { estimateId: "e-1", priceItemId: "pi-1", quantity: 1 } },
    ]);
  });

  it("adds a custom line, taxable unless the owner says not", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    await screen.findByRole("heading", { name: "Estimate 1001" });

    await userEvent.click(screen.getByRole("button", { name: "Custom line" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a custom line" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Haul away old heater");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Unit price" }), "75");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add line" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      {
        command: "addCustomLine",
        body: {
          estimateId: "e-1",
          name: "Haul away old heater",
          description: null,
          unitPrice: { minorUnits: 7500, currency: "USD" },
          quantity: 1,
          taxable: true,
        },
      },
    ]);
  });

  it("removes a line from a draft", async () => {
    renderRoute("/estimates/e-1", { permissions: [ESTIMATES_READ, ESTIMATES_WRITE] });
    const row = (await screen.findByText("Clear one drain with a cable machine")).closest("tr") as HTMLElement;

    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Line removed")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "removeLine", body: { id: "l-1" } }]);
  });
});
