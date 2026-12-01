// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { PriceItemRow } from "../../contract.gen";
import { PRICEBOOK_MANAGE, PRICEBOOK_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

const item = (id: string, name: string, minorUnits: number, retired = false): PriceItemRow => ({
  id,
  name,
  description: `${name}, parts and labor`,
  price: { minorUnits, currency: "USD" },
  taxable: true,
  status: retired ? "Retired" : "Active",
  canRetire: !retired,
  canRestore: retired,
  version: 0,
});
const ITEMS = [item("p-1", "Drain cleaning", 18900), item("p-2", "Sump pump", 64500, true)];

let asked: URLSearchParams[];
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  asked = [];
  sent = [];
  server.use(
    http.get("/api/queries/priceItems", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf(ITEMS, {}));
    }),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "p-3" }, events: [] });
    }),
  );
});

const rowOf = async (name: string) => (await screen.findByText(name)).closest("tr") as HTMLElement;

describe("/price-book", () => {
  it("shows the active services, each price lined up at the end", async () => {
    renderRoute("/price-book", { permissions: [PRICEBOOK_READ] });

    const row = await rowOf("Drain cleaning");
    const price = within(row).getByText("$189.00").closest("td") as HTMLElement;
    expect(getComputedStyle(price).textAlign).toBe("end");
    expect(Object.fromEntries(asked[0])).toMatchObject({ status: "active", sortBy: "NAME" });
  });

  it("asks for the retired ones when the chip says so", async () => {
    renderRoute("/price-book", { permissions: [PRICEBOOK_READ] });
    await rowOf("Drain cleaning");

    await userEvent.click(screen.getByRole("button", { name: "Retired" }));

    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("retired"));
  });

  it("retires an active service and restores a retired one from its row", async () => {
    renderRoute("/price-book", { permissions: [PRICEBOOK_READ, PRICEBOOK_MANAGE] });
    const active = await rowOf("Drain cleaning");
    const retired = await rowOf("Sump pump");
    expect(within(active).queryByRole("button", { name: "Restore" })).toBeNull();
    expect(within(retired).queryByRole("button", { name: "Retire" })).toBeNull();

    await userEvent.click(within(active).getByRole("button", { name: "Retire" }));
    expect(await screen.findByText("Service retired")).toBeInTheDocument();
    await userEvent.click(within(retired).getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Service restored")).toBeInTheDocument();

    expect(sent).toEqual([
      { command: "retirePriceItem", body: { id: "p-1" } },
      { command: "restorePriceItem", body: { id: "p-2" } },
    ]);
  });

  it("adds a service in a dialog that closes once it is saved", async () => {
    renderRoute("/price-book", { permissions: [PRICEBOOK_READ, PRICEBOOK_MANAGE] });
    await rowOf("Drain cleaning");

    await userEvent.click(screen.getByRole("button", { name: "New service" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a service" });
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "Water heater flush");
    await userEvent.type(screen.getByRole("textbox", { name: "Price" }), "149");
    await userEvent.click(screen.getByRole("button", { name: "Add service" }));

    await waitFor(() => expect(dialog).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([
      {
        command: "addPriceItem",
        body: {
          name: "Water heater flush",
          description: null,
          price: { minorUnits: 14900, currency: "USD" },
          taxable: true,
        },
      },
    ]);
    expect(await screen.findByText("Service added")).toBeInTheDocument();
  });
});
