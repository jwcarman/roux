// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { MyJobRow } from "../../../contract.gen";
import { JOBS_WORK } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const NEXT: MyJobRow = {
  id: "j-1",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  work: "Drain cleaning",
  status: "Scheduled",
  at: "13:30",
};

let jobs: MyJobRow[];

beforeEach(() => {
  jobs = [NEXT];
  server.use(
    http.get("/api/queries/myJobs", () => HttpResponse.json(pageOf(jobs, {}))),
    // The job a card opens: its own page's test shows it.
    http.get("/api/queries/myJob", () => new HttpResponse(null, { status: 404 })),
  );
});

describe("/today", () => {
  it("shows a plumber's jobs today as cards, each opening its job", async () => {
    const { router } = renderRoute("/today", { permissions: [JOBS_WORK] });

    expect(await screen.findByRole("heading", { name: "Today" })).toBeInTheDocument();
    const card = await screen.findByRole("link", { name: /Dana Diaz/ });
    expect(card).toHaveTextContent("1:30 PM");
    expect(card).toHaveTextContent("12 Elm St, Columbus");
    expect(card).toHaveTextContent("Scheduled");

    await userEvent.click(card);

    await waitFor(() => expect(router.state.location.pathname).toBe("/today/j-1"));
  });

  it("says when there is nothing today", async () => {
    jobs = [];
    renderRoute("/today", { permissions: [JOBS_WORK] });

    expect(await screen.findByText("No jobs today")).toBeInTheDocument();
  });
});
