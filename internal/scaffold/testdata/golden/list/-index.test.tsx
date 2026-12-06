// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { LabelRow } from "../../../contract.gen";
import { LABELS_MANAGE, LABELS_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const ROW: LabelRow = { id: "id-1", name: "Example name", colour: "gray", createdByName: "Example created by name", uses: 3, owner: { id: "owner-1", name: "Example owner", active: true }, version: 0 };

let asked: URLSearchParams[];
let sent: unknown[];

beforeEach(() => {
  asked = [];
  sent = [];
  document.cookie = "XSRF-TOKEN=token";
  server.use(
    http.get("/api/queries/labels", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf([ROW], {}));
    }),
    http.post("/api/commands/addLabel", async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json({ result: { id: "added-1" }, events: [] });
    }),
  );
});

describe("/labels", () => {
  it("lists the labels, a page at a time in their default order", async () => {
    renderRoute("/labels", { permissions: [LABELS_READ] });
    expect(await screen.findByText("Example name", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(Object.fromEntries(asked[0])).toMatchObject({ pageIndex: "0", sortBy: "NAME", sortDirection: "ASC" });
  });

  it("adds a label", async () => {
    renderRoute("/labels", { permissions: [LABELS_READ, LABELS_MANAGE] });
    expect(await screen.findByText("Example name", {}, { timeout: 5000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New label" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a label" });
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Example name");
    await userEvent.click(within(dialog).getByRole("combobox", { name: /^Colour/ }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "Gray" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(sent).toEqual([{ name: "Example name", colour: "gray" }]));
  });
});
