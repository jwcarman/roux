// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { server } from "../testing/server";
import { getJson, sendJson } from "./client";
import { pageFrom, pageHeaders } from "./page";

describe("the page a request comes from", () => {
  afterEach(() => pageFrom(() => undefined));

  it("is sent as the baggage member roux.page, the route pattern encoded", async () => {
    pageFrom(() => "/customers/$customerId");
    const seen: (string | null)[] = [];
    server.use(
      // A write first fetches its CSRF cookie.
      http.get("/api/roux/auth/me", () => HttpResponse.json({})),
      http.get("/api/queries/customers", ({ request }) => {
        seen.push(request.headers.get("baggage"));
        return HttpResponse.json([]);
      }),
      http.post("/api/commands/addCustomer", ({ request }) => {
        seen.push(request.headers.get("baggage"));
        return HttpResponse.json({});
      }),
    );
    await getJson("queries/customers");
    await sendJson("POST", "commands/addCustomer", {});
    expect(seen).toEqual(["roux.page=%2Fcustomers%2F%24customerId", "roux.page=%2Fcustomers%2F%24customerId"]);
  });

  it("is not sent when no router has named one", () => {
    expect(pageHeaders()).toEqual({});
  });
});
