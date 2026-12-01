// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "@jwcarman/roux-web/testing";
import type { Label } from "../../../contract.gen";
import { LABELS_MANAGE, LABELS_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const RECORD: Label = { id: "id-1", name: "Example name", colour: "gray", note: "Example note", contact: "pat@example.com", createdAt: "2026-01-15T14:30:00Z", version: 0 };

let sent: unknown[];

beforeEach(() => {
  sent = [];
  document.cookie = "XSRF-TOKEN=token";
  server.use(
    http.get("/api/queries/label", () => HttpResponse.json(RECORD)),
    http.post("/api/commands/editLabel", async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json({ result: { id: RECORD.id }, events: [] });
    }),
  );
});

describe("/labels/$labelId", () => {
  it("shows the label", async () => {
    renderRoute("/labels/label-1", { permissions: [LABELS_READ] });
    expect(await screen.findByRole("heading", { name: "Example name" }, { timeout: 5000 })).toBeInTheDocument();
  });

  it("saves an edit at the version the label was loaded at", async () => {
    renderRoute("/labels/label-1", { permissions: [LABELS_READ, LABELS_MANAGE] });
    expect(await screen.findByRole("heading", { name: "Example name" }, { timeout: 5000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit label" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual([{ id: "label-1", version: 0, name: "Example name", colour: "gray", note: "Example note", contact: "pat@example.com" }]));
  });
});
