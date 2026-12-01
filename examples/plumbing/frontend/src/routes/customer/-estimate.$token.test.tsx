// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { CustomerEstimate, EstimateLineRow } from "../../contract.gen";
import { ESTIMATES_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });

const OPEN: CustomerEstimate = {
  id: "e-1",
  title: "Estimate 1023",
  customerName: "Priya Shah",
  propertyLabel: "77 Birch Rd, Dublin",
  status: "Open",
  sentOn: "2026-11-30",
  expiresOn: "2026-12-30",
  decidedOn: null,
  subtotal: usd(8900),
  tax: usd(0),
  total: usd(8900),
  taxRate: 7.25,
  signedBy: null,
  declineReason: null,
  canDecide: true,
};

const CALL: EstimateLineRow = {
  id: "l-1",
  name: "Service call",
  description: "Trip and the first half hour on site",
  quantity: 1,
  unitPrice: usd(8900),
  amount: usd(8900),
  taxable: false,
  canRemove: false,
};

let estimate: CustomerEstimate | null;
let tokens: (string | null)[];
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  estimate = OPEN;
  tokens = [];
  sent = [];
  server.use(
    http.get("/api/queries/customerEstimate", ({ request }) => {
      tokens.push(new URL(request.url).searchParams.get("token"));
      return estimate
        ? HttpResponse.json(estimate)
        : HttpResponse.json(
            { status: 410, title: "Gone", detail: "This link no longer works: ask whoever sent it for a new one" },
            { status: 410, headers: { "Content-Type": "application/problem+json" } },
          );
    }),
    http.get("/api/queries/customerEstimateLines", ({ request }) => {
      tokens.push(new URL(request.url).searchParams.get("token"));
      return HttpResponse.json(pageOf([CALL], {}));
    }),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: null, events: [] });
    }),
  );
});

const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;

describe("/customer/estimate/$token", () => {
  it("shows the estimate the link opens, with a Print button, to a customer who is not signed in", async () => {
    renderRoute("/customer/estimate/tok-1", { permissions: null });

    expect(await screen.findByRole("heading", { name: "Estimate 1023" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeInTheDocument();
    expect(within(valueOf("Prepared for")).getByText("Priya Shah")).toBeInTheDocument();
    expect(within(valueOf("Total")).getByText("$89.00")).toBeInTheDocument();
    expect(await screen.findByText("Trip and the first half hour on site")).toBeInTheDocument();
    expect(screen.queryByText("Accepted by")).not.toBeInTheDocument();
    expect(new Set(tokens)).toEqual(new Set(["tok-1"]));
  });

  it("draws the customer's page, not the app, for someone signed in", async () => {
    renderRoute("/customer/estimate/tok-1", { permissions: [ESTIMATES_READ] });

    expect(await screen.findByRole("heading", { name: "Estimate 1023" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Estimates" })).not.toBeInTheDocument();
  });

  it("accepts with the name the customer types, and the link's token", async () => {
    renderRoute("/customer/estimate/tok-1", { permissions: null });
    await screen.findByRole("heading", { name: "Estimate 1023" });

    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("dialog", { name: "Accept this estimate" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Your name" }), "Priya Shah");
    await userEvent.click(within(dialog).getByRole("button", { name: "Accept estimate" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(await screen.findByText("Thank you: the estimate is accepted")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "customerAcceptEstimate", body: { token: "tok-1", signedBy: "Priya Shah" } }]);
  });

  it("declines, with the reason the customer gives, and the link's token", async () => {
    renderRoute("/customer/estimate/tok-1", { permissions: null });
    await screen.findByRole("heading", { name: "Estimate 1023" });

    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    const dialog = await screen.findByRole("dialog", { name: "Decline this estimate" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Tell us why (optional)" }), "Too dear");
    await userEvent.click(within(dialog).getByRole("button", { name: "Decline estimate" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([{ command: "customerDeclineEstimate", body: { token: "tok-1", reason: "Too dear" } }]);
  });

  it("shows the outcome once decided, with no Accept or Decline", async () => {
    estimate = { ...OPEN, status: "Accepted", decidedOn: "2026-12-01", signedBy: "Priya Shah", canDecide: false };
    renderRoute("/customer/estimate/tok-1", { permissions: null });
    await screen.findByRole("heading", { name: "Estimate 1023" });

    expect(within(valueOf("Accepted by")).getByText("Priya Shah")).toBeInTheDocument();
    expect(within(valueOf("Decided")).getByText("Dec 1, 2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  });

  it("says a link that no longer works is gone", async () => {
    estimate = null;
    renderRoute("/customer/estimate/tok-old", { permissions: null });

    expect(await screen.findByText("This link no longer works")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});
