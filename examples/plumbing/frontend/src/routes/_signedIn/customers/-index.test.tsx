// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { CustomerRow } from "../../../contract.gen";
import { CUSTOMERS_READ, CUSTOMERS_WRITE } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const DANA: CustomerRow = {
  id: "c-1",
  name: "Dana Diaz",
  email: "dana@example.com",
  phone: "614-555-0142",
  sendTexts: true,
  propertyCount: 2,
  firstAddress: "12 Elm St, Columbus",
  version: 0,
};

let asked: URLSearchParams[];
let added: unknown[];

beforeEach(() => {
  asked = [];
  added = [];
  server.use(
    http.get("/api/queries/customers", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf([DANA], {}));
    }),
    http.post("/api/commands/addCustomer", async ({ request }) => {
      added.push(await request.json());
      return HttpResponse.json({ result: { id: "c-2" }, events: [] });
    }),
  );
});

const field = (name: string) => screen.getByRole("textbox", { name });

describe("/customers", () => {
  it("lists the customers by name, a count lined up at the end", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ] });

    const row = (await screen.findByText("Dana Diaz")).closest("tr") as HTMLElement;
    expect(within(row).getByText("12 Elm St, Columbus")).toBeInTheDocument();
    expect(within(row).getByText("dana@example.com")).toBeInTheDocument();
    expect(getComputedStyle(within(row).getByText("2").closest("td") as HTMLElement).textAlign).toBe("end");
    expect(Object.fromEntries(asked[0])).toMatchObject({ pageIndex: "0", sortBy: "NAME", sortDirection: "ASC" });
  });

  it("opens a customer's page from a click anywhere on their row", async () => {
    server.use(
      http.get("/api/queries/customer", () => HttpResponse.json({ ...DANA, version: 0 })),
      http.get("/api/queries/properties", () => HttpResponse.json(pageOf([], {}))),
      http.get("/api/queries/estimates", () => HttpResponse.json(pageOf([], {}))),
      http.get("/api/queries/propertyChoices", () => HttpResponse.json({ properties: [] })),
    );
    const { router } = renderRoute("/customers", { permissions: [CUSTOMERS_READ] });
    const row = (await screen.findByText("Dana Diaz")).closest("tr") as HTMLElement;

    await userEvent.click(within(row).getByText("614-555-0142"));

    expect(await screen.findByRole("heading", { name: "Dana Diaz" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/customers/c-1");
  });

  it("searches as the owner types", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ] });
    await screen.findByText("Dana Diaz");

    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "dana");

    await waitFor(() => expect(asked.at(-1)?.get("search")).toBe("dana"));
  });

  it("adds a customer in a dialog that closes once it is saved", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ, CUSTOMERS_WRITE] });
    await screen.findByText("Dana Diaz");

    await userEvent.click(screen.getByRole("button", { name: "New customer" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a customer" });
    await userEvent.type(field("Name"), "Lee Park");
    await userEvent.type(field("Phone"), "614 555 0100");
    await userEvent.click(screen.getByRole("checkbox", { name: "Send texts" }));
    await userEvent.type(field("Property address"), "5 Pine St");
    await userEvent.type(field("City"), "Dublin");
    await userEvent.type(field("Postal code"), "43017");
    await userEvent.click(screen.getByRole("button", { name: "Add customer" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(added).toEqual([
      {
        name: "Lee Park",
        phone: "614 555 0100",
        sendTexts: true,
        email: null,
        address: "5 Pine St",
        city: "Dublin",
        postalCode: "43017",
      },
    ]);
    expect(await screen.findByText("Customer added")).toBeInTheDocument();
  });

  it("refuses an email that is not an address before sending it", async () => {
    renderRoute("/customers", { permissions: [CUSTOMERS_READ, CUSTOMERS_WRITE] });
    await screen.findByText("Dana Diaz");

    await userEvent.click(screen.getByRole("button", { name: "New customer" }));
    await screen.findByRole("dialog");
    await userEvent.type(field("Email"), "lee@");
    await userEvent.click(screen.getByRole("button", { name: "Add customer" }));

    expect(await screen.findByText("Must be a valid email address")).toBeInTheDocument();
    expect(added).toEqual([]);
  });
});
