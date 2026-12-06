// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { Customer, EstimateRow, PropertyRow } from "../../../contract.gen";
import { CUSTOMERS_READ, CUSTOMERS_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const DANA: Customer = {
  id: "c-1",
  name: "Dana Diaz",
  email: "dana@example.com",
  phone: null,
  sendTexts: false,
  version: 0,
};
const ELM: PropertyRow = {
  id: "p-1",
  address: "12 Elm St",
  city: "Columbus",
  postalCode: "43215",
  note: "Dog in the yard",
};

const SENT: EstimateRow = {
  id: "e-1",
  number: 1001,
  reference: "1001",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  status: "Sent",
  total: { minorUnits: 46785, currency: "USD" },
  expiresOn: "2026-12-31",
  version: 0,
};

let asked: { query: string; params: URLSearchParams }[];
let added: unknown[];

beforeEach(() => {
  asked = [];
  added = [];
  server.use(
    http.get("/api/queries/customer", ({ request }) => {
      asked.push({ query: "customer", params: new URL(request.url).searchParams });
      return HttpResponse.json(DANA);
    }),
    http.get("/api/queries/properties", ({ request }) => {
      asked.push({ query: "properties", params: new URL(request.url).searchParams });
      return HttpResponse.json(pageOf([ELM], {}));
    }),
    http.get("/api/queries/estimates", ({ request }) => {
      asked.push({ query: "estimates", params: new URL(request.url).searchParams });
      return HttpResponse.json(pageOf([SENT], {}));
    }),
    http.get("/api/queries/propertyChoices", () =>
      HttpResponse.json({ properties: [{ value: "p-1", label: "12 Elm St, Columbus" }] }),
    ),
    http.post("/api/commands/:command", async ({ params, request }) => {
      added.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: params.command === "createEstimate" ? "e-2" : "p-2" }, events: [] });
    }),
  );
});

const field = (name: string) => screen.getByRole("textbox", { name });
const valueOf = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;

describe("/customers/$customerId", () => {
  it("shows the customer from the path, a dash for a phone they haven't given, and their properties", async () => {
    renderRoute("/customers/c-1", { permissions: [CUSTOMERS_READ] });

    expect(await screen.findByRole("heading", { name: "Dana Diaz" })).toBeInTheDocument();
    expect(within(valueOf("Email")).getByText("dana@example.com")).toBeInTheDocument();
    expect(within(valueOf("Phone")).getByText("—")).toBeInTheDocument();
    expect(within(valueOf("Texts")).getByText("No")).toBeInTheDocument();
    expect(await screen.findByText("Dog in the yard")).toBeInTheDocument();
    expect(await screen.findByText("$467.85")).toBeInTheDocument();
    expect(asked.map(({ query, params }) => [query, params.get("id") ?? params.get("customerId")]).sort()).toEqual([
      ["customer", "c-1"],
      ["estimates", "c-1"],
      ["properties", "c-1"],
    ]);
  });

  it("adds a property for this customer in a dialog that closes once it is saved", async () => {
    renderRoute("/customers/c-1", { permissions: [CUSTOMERS_READ, CUSTOMERS_WRITE] });
    await screen.findByRole("heading", { name: "Dana Diaz" });

    await userEvent.click(screen.getByRole("button", { name: "New property" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a property" });
    await userEvent.type(field("Address"), "88 Lake Rd");
    await userEvent.type(field("City"), "Westerville");
    await userEvent.type(field("Postal code"), "43081");
    await userEvent.click(screen.getByRole("button", { name: "Add property" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(added).toEqual([
      {
        command: "addProperty",
        body: { customerId: "c-1", address: "88 Lake Rd", city: "Westerville", postalCode: "43081", note: null },
      },
    ]);
    expect(await screen.findByText("Property added")).toBeInTheDocument();
  });

  it("changes the contact in a dialog that opens on the customer as they are, from the version shown", async () => {
    renderRoute("/customers/c-1", { permissions: [CUSTOMERS_READ, CUSTOMERS_WRITE] });
    await screen.findByRole("heading", { name: "Dana Diaz" });

    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit contact" });
    expect(field("Name")).toHaveValue("Dana Diaz");
    expect(field("Email")).toHaveValue("dana@example.com");
    expect(field("Phone")).toHaveValue("");
    await userEvent.type(field("Phone"), "614-555-0142");
    await userEvent.click(within(dialog).getByText("Send texts"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(added).toEqual([
      {
        command: "editCustomer",
        body: {
          id: "c-1",
          name: "Dana Diaz",
          phone: "+16145550142",
          email: "dana@example.com",
          sendTexts: true,
          version: 0,
        },
      },
    ]);
    expect(await screen.findByText("Contact saved")).toBeInTheDocument();
  });

  it("starts an estimate for a property of this customer and opens it", async () => {
    server.use(
      http.get("/api/queries/estimate", () => HttpResponse.json({})),
      http.get("/api/queries/estimateLines", () => HttpResponse.json(pageOf([], {}))),
      http.get("/api/queries/priceChoices", () => HttpResponse.json({ items: [] })),
    );
    const { router } = renderRoute("/customers/c-1", { permissions: [CUSTOMERS_READ, CUSTOMERS_WRITE] });
    await screen.findByRole("heading", { name: "Dana Diaz" });

    await userEvent.click(screen.getByRole("button", { name: "New estimate" }));
    const dialog = await screen.findByRole("dialog", { name: "Start an estimate" });
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Property" }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "12 Elm St, Columbus" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Start estimate" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/estimates/e-2"));
    expect(added).toEqual([{ command: "createEstimate", body: { customerId: "c-1", propertyId: "p-1" } }]);
  });
});
