// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { CustomerRow } from "../../../contract.gen";
import { CUSTOMERS_MANAGE, CUSTOMERS_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ROW: CustomerRow = { id: "id-1", name: "Example name", phone: "Example phone", email: "Example email", address: "Example address", createdAt: "2026-01-15T14:30:00Z" };

let asked: URLSearchParams[];
let sent: unknown[];

beforeEach(() => {
  asked = [];
  sent = [];
  document.cookie = "XSRF-TOKEN=token";
  server.use(
    http.get("/api/queries/customers", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf([ROW], {}));
    }),
    http.post("/api/commands/saveCustomer", async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json({ result: { id: "added-1" }, events: [] });
    }),
  );
});

describe("/customers", () => {
  it("lists the customers, a page at a time in their default order", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ] });
    expect(await screen.findByText("Example name", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(Object.fromEntries(asked[0])).toMatchObject({ pageIndex: "0", sortBy: "CREATED_AT", sortDirection: "DESC" });
  });

  it("adds a customer", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ, CUSTOMERS_MANAGE] });
    expect(await screen.findByText("Example name", {}, { timeout: 5000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New customer" }));
    const dialog = await screen.findByRole("dialog", { name: "New customer" });
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Example name");
    await userEvent.type(within(dialog).getByLabelText(/^Phone/), "614-555-0100");
    await userEvent.type(within(dialog).getByLabelText(/^Email/), "pat@example.com");
    await userEvent.type(within(dialog).getByLabelText(/^Address/), "Example address");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save customer" }));
    await waitFor(() => expect(sent).toEqual([{ name: "Example name", phone: "614-555-0100", email: "pat@example.com", address: "Example address" }]));
  });
});
