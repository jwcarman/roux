// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { EstimateRow } from "../../../contract.gen";
import { ESTIMATES_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ROW: EstimateRow = {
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

let asked: URLSearchParams[];

beforeEach(() => {
  asked = [];
  server.use(
    http.get("/api/queries/estimates", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf([ROW], {}));
    }),
  );
});

describe("/estimates", () => {
  it("lists every estimate, the newest number first", async () => {
    renderRoute("/estimates", { permissions: [ESTIMATES_READ] });

    expect(await screen.findByText("Dana Diaz")).toBeInTheDocument();
    expect(screen.getByText("$467.85")).toBeInTheDocument();
    expect(Object.fromEntries(asked[0])).toMatchObject({ sortBy: "NUMBER", sortDirection: "DESC" });
  });

  it("asks for one status when its chip is picked", async () => {
    renderRoute("/estimates", { permissions: [ESTIMATES_READ] });
    await screen.findByText("Dana Diaz");

    await userEvent.click(screen.getByRole("button", { name: "Sent" }));

    await waitFor(() => expect(asked.at(-1)?.get("status")).toBe("sent"));
  });

  it("opens an estimate on a click on its row", async () => {
    server.use(
      http.get("/api/queries/estimate", () => HttpResponse.json({})),
      http.get("/api/queries/estimateLines", () => HttpResponse.json(pageOf([], {}))),
      http.get("/api/queries/priceChoices", () => HttpResponse.json({ items: [] })),
    );
    const { router } = renderRoute("/estimates", { permissions: [ESTIMATES_READ] });

    await userEvent.click(await screen.findByText("12 Elm St, Columbus"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/estimates/e-1"));
  });
});
