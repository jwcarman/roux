// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { pageOf } from "../testing/pages";
import { server } from "../testing/server";
import { CALENDAR_MAX_PAGES, fetchRange } from "./allPages";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));

/** Answers the items query from `all`, recording each request's params. */
function answer(all: { id: string }[]) {
  const asked: URLSearchParams[] = [];
  server.use(
    http.get("/api/queries/items", ({ request }) => {
      const params = new URL(request.url).searchParams;
      asked.push(params);
      return HttpResponse.json(
        pageOf(all, { pageIndex: Number(params.get("pageIndex")), pageSize: Number(params.get("pageSize")) }),
      );
    }),
  );
  return asked;
}

describe("fetchRange", () => {
  it("asks for pages of 100 until there are no more, with the args every time", async () => {
    const asked = answer(rows(250));
    const page = await fetchRange("items", { from: "2026-12-01", to: "2026-12-31" }, new AbortController().signal);
    expect(page.data).toHaveLength(250);
    expect(page.data[249]).toEqual({ id: "249" });
    expect(page.pagination.hasNext).toBe(false);
    expect(page.pagination.totalElementCount).toBe(250);
    expect(asked.map((p) => [p.get("pageIndex"), p.get("pageSize"), p.get("from"), p.get("to")])).toEqual([
      ["0", "100", "2026-12-01", "2026-12-31"],
      ["1", "100", "2026-12-01", "2026-12-31"],
      ["2", "100", "2026-12-01", "2026-12-31"],
    ]);
  });

  it("asks once for a range with nothing in it", async () => {
    const asked = answer([]);
    const page = await fetchRange("items", {}, new AbortController().signal);
    expect(page.data).toEqual([]);
    expect(page.pagination.hasNext).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it("capsAtTenPages: stops at the cap and says there is more", async () => {
    const asked = answer(rows(1500));
    const page = await fetchRange("items", {}, new AbortController().signal);
    expect(CALENDAR_MAX_PAGES).toBe(10);
    expect(asked).toHaveLength(10);
    expect(page.data).toHaveLength(1000);
    expect(page.pagination.hasNext).toBe(true);
  });

  it("stops at exactly the cap without saying there is more when there isn't", async () => {
    answer(rows(1000));
    const page = await fetchRange("items", {}, new AbortController().signal);
    expect(page.data).toHaveLength(1000);
    expect(page.pagination.hasNext).toBe(false);
  });

  it("aFailedPageFailsTheRange", async () => {
    server.use(
      http.get("/api/queries/items", ({ request }) =>
        new URL(request.url).searchParams.get("pageIndex") === "1"
          ? HttpResponse.json({ status: 500, title: "Internal Server Error" }, { status: 500 })
          : HttpResponse.json(pageOf(rows(300), { pageIndex: 0, pageSize: 100 })),
      ),
    );
    await expect(fetchRange("items", {}, new AbortController().signal)).rejects.toThrow();
  });
});
