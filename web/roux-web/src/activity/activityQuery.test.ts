// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../testing/server";
import { activityQuery } from "./activityQuery";

const PAGE = {
  data: [],
  pagination: {
    pageIndex: 2,
    pageSize: 20,
    totalElementCount: 0,
    totalPageCount: 0,
    hasNext: false,
    hasPrevious: true,
  },
};

describe("activityQuery", () => {
  it("keeps the app's key, so the history refreshes with its record", () => {
    expect(
      activityQuery(["students", "detail", "s1", "activities"], "queries/studentHistory", { id: "s1" }).queryKey,
    ).toEqual(["students", "detail", "s1", "activities"]);
  });

  it("asks the history's query for the page it is given, the first unless told, beside its params", async () => {
    const asked: Record<string, string>[] = [];
    server.use(
      http.get("/api/queries/studentHistory", ({ request }) => {
        asked.push(Object.fromEntries(new URL(request.url).searchParams));
        return HttpResponse.json(PAGE);
      }),
    );
    const query = activityQuery(["history"], "queries/studentHistory", { id: "s1" });

    expect(await query.fetch({ pageIndex: 2 }, new AbortController().signal)).toEqual(PAGE);
    await query.fetch({}, new AbortController().signal);

    expect(asked).toEqual([
      { id: "s1", pageIndex: "2" },
      { id: "s1", pageIndex: "0" },
    ]);
  });

  it("asks a feed with no params of its own for only the page", async () => {
    const asked: Record<string, string>[] = [];
    server.use(
      http.get("/api/queries/activityFeed", ({ request }) => {
        asked.push(Object.fromEntries(new URL(request.url).searchParams));
        return HttpResponse.json(PAGE);
      }),
    );
    await activityQuery(["feed"], "queries/activityFeed").fetch({}, new AbortController().signal);

    expect(asked).toEqual([{ pageIndex: "0" }]);
  });
});
