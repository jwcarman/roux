// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import { USERS_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

// An app whose owners start on Home and whose team members start on Users.
vi.mock("../../app.gen", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../app.gen")>();
  const roles = [
    { id: "superadmin", name: "Owner", permissions: ["users.read", "theme.manage"], start: "/" },
    { id: "user", name: "Team member", permissions: ["users.read"], start: "/users" },
  ];
  return { ...real, APP: { ...real.APP, roles } };
});

describe("opening the app when the role starts on another page", () => {
  it("goes to the role's start page", async () => {
    server.use(http.get("/api/roux/users", () => HttpResponse.json(pageOf([], {}))));
    const { router } = renderRoute("/", { permissions: [USERS_READ], role: "user" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/users"));
  });

  it("shows Home to a role that starts there", async () => {
    const { router } = renderRoute("/", { permissions: [USERS_READ], role: "superadmin" });
    expect(await screen.findByRole("heading", { name: /^Welcome/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows Home itself, not the start page, to a caller a guard turned away", async () => {
    // May open the start page (Users) but not Appearance: Appearance's guard sends them to Home.
    const { router } = renderRoute("/appearance", { permissions: [USERS_READ], role: "user" });
    expect(await screen.findByRole("heading", { name: /^Welcome/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });
});
