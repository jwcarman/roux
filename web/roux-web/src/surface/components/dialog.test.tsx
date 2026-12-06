// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "../../theme";
import { renderSurface, startSurface } from "../testSurface";
import { CommandSuccesses, CommandSuccessesContext } from "./dialog";

const newCustomer = [
  { id: "root", component: "Row", children: ["page"] },
  { id: "page", component: "Text", text: "Customers" },
  { id: "add", component: "Dialog", label: "New customer", title: "Add a customer", children: ["addForm"] },
  { id: "addForm", component: "Form", child: "addFields", submit: "save", actions: ["save"] },
  { id: "addFields", component: "Column", children: ["name"] },
  { id: "name", component: "TextField", label: "Name", value: { "@path": "/draft/name" } },
  {
    id: "save",
    component: "Button",
    label: "Add customer",
    action: { event: { name: "addCustomer", context: { name: { "@path": "/draft/name" } } } },
  },
];

const withDialog = newCustomer.map((c) => (c.id === "root" ? { ...c, children: ["page", "add"] } : c));

function renderDialog() {
  const successes = new CommandSuccesses();
  const { element } = startSurface(withDialog, { draft: { name: "" } });
  render(
    <ThemeProvider>
      <CommandSuccessesContext.Provider value={successes}>{element}</CommandSuccessesContext.Provider>
    </ThemeProvider>,
  );
  return successes;
}

const open = () => userEvent.click(screen.getByRole("button", { name: "New customer" }));

describe("Dialog", () => {
  it("is its button until clicked, then shows its title and children", async () => {
    renderDialog();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByLabelText("Name")).toBeNull();
    // A plus before its label says it adds; the icon is hidden from a screen reader, which reads the label.
    const button = screen.getByRole("button", { name: "New customer" });
    expect(button.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(button.firstElementChild?.tagName.toLowerCase()).toBe("svg");

    await open();

    const dialog = await screen.findByRole("dialog", { name: "Add a customer" });
    expect(dialog).toContainElement(screen.getByLabelText("Name"));
    expect(dialog).toContainElement(screen.getByRole("button", { name: "Add customer" }));
  });

  it("opens a Select's list inside itself, so picking an option is not a click outside", async () => {
    const withSize = withDialog.map((c) => (c.id === "addFields" ? { ...c, children: ["name", "size"] } : c));
    const size = {
      id: "size",
      component: "Select",
      label: "Size",
      value: { "@path": "/draft/size" },
      options: [
        { value: "s", label: "Small" },
        { value: "l", label: "Large" },
      ],
    };
    renderSurface([...withSize, size], { draft: { name: "", size: "s" } });
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Add a customer" });

    await userEvent.click(within(dialog).getByRole("combobox", { name: "Size" }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "Large" }));

    expect(within(dialog).getByRole("combobox", { name: "Size" })).toHaveValue("Large");
    expect(dialog).toHaveAttribute("data-state", "open");
  });

  it("acts on a record without a plus when it adds nothing, solid unless told otherwise", () => {
    renderSurface(
      [
        { id: "root", component: "Row", children: ["schedule", "same", "correct"] },
        { id: "schedule", component: "Dialog", label: "Schedule", title: "Schedule", adds: false, children: ["one"] },
        { id: "same", component: "Dialog", label: "Same", title: "Same", variant: "solid", children: ["two"] },
        {
          id: "correct",
          component: "Dialog",
          label: "Correct times",
          title: "Correct the times",
          adds: false,
          variant: "outline",
          children: ["three"],
        },
        { id: "one", component: "Text", text: "One" },
        { id: "two", component: "Text", text: "Two" },
        { id: "three", component: "Text", text: "Three" },
      ],
      {},
    );
    const button = (name: string) => screen.getByRole("button", { name });
    expect(button("Schedule").querySelector("svg")).toBeNull();
    expect(button("Correct times").querySelector("svg")).toBeNull();
    expect(button("Same").querySelector("svg")).not.toBeNull();
    expect(button("Schedule").className).toBe(button("Same").className);
    expect(button("Correct times").className).not.toBe(button("Same").className);
  });

  it("puts its own Cancel in its Form's action row, before the submit", async () => {
    renderDialog();
    await open();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent)
        .filter((text) => text === "Add customer" || text === "Cancel"),
    ).toEqual(["Cancel", "Add customer"]);
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    expect(cancel.parentElement).toContainElement(within(dialog).getByRole("button", { name: "Add customer" }));
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveAttribute("type", "button");
  });

  it("closes on Cancel without sending anything", async () => {
    const sent: unknown[] = [];
    renderSurface(withDialog, { draft: { name: "Lee" } }, (action) => sent.push(action));
    await open();
    await screen.findByRole("dialog");

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed"));
    expect(sent).toEqual([]);
  });

  it("leaves a Form on the page as it is: its submit alone, no Cancel", () => {
    const onPage = newCustomer.map((c) => (c.id === "root" ? { ...c, children: ["page", "addForm"] } : c));
    renderSurface(onPage);

    expect(screen.getByRole("button", { name: "Add customer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("shows its button only while its visible is true", () => {
    const allowedBy = (path: string) =>
      withDialog.map((c) => (c.id === "add" ? { ...c, visible: { "@path": path } } : c));
    renderSurface(allowedBy("/no"), { no: false, draft: { name: "" } });
    expect(screen.queryByRole("button", { name: "New customer" })).toBeNull();
    cleanup();
    renderSurface(allowedBy("/yes"), { yes: true, draft: { name: "" } });
    expect(screen.getByRole("button", { name: "New customer" })).toBeInTheDocument();
  });

  it("closes on its close button", async () => {
    renderDialog();
    await open();
    await screen.findByRole("dialog");

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed"));
  });

  it("closes when a command one of its components sent succeeds", async () => {
    const successes = renderDialog();
    await open();
    await screen.findByRole("dialog");

    act(() => successes.succeeded("save"));

    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed"));
  });

  it("stays open when a command from elsewhere on the page succeeds", async () => {
    const successes = renderDialog();
    await open();
    await screen.findByRole("dialog");

    // An async act lets the dialog's own state machine settle, as it does before a close shows.
    await act(() => {
      successes.succeeded("page");
      return Promise.resolve();
    });

    expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "open");
  });

  it("is left closed by a success while it is closed", () => {
    const successes = renderDialog();

    act(() => successes.succeeded("save"));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens and closes on a page without a surface's command successes", async () => {
    const components = newCustomer.map((c) => (c.id === "root" ? { ...c, children: ["page", "add"] } : c));
    renderSurface(components, { draft: { name: "" } });

    await open();
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed"));
  });

  it("listens to the surface's latest successes", async () => {
    const first = new CommandSuccesses();
    const latest = new CommandSuccesses();
    const components = newCustomer.map((c) => (c.id === "root" ? { ...c, children: ["page", "add"] } : c));
    const { element } = startSurface(components, { draft: { name: "" } });
    const page = (successes: CommandSuccesses) => (
      <ThemeProvider>
        <CommandSuccessesContext.Provider value={successes}>{element}</CommandSuccessesContext.Provider>
      </ThemeProvider>
    );
    const { rerender } = render(page(first));
    rerender(page(latest));
    await open();
    await screen.findByRole("dialog");

    act(() => latest.succeeded("save"));

    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed"));
  });
});

describe("CommandSuccesses", () => {
  it("tells each listener the component that sent the command, until it unsubscribes", () => {
    const successes = new CommandSuccesses();
    const heard: string[] = [];
    const stop = successes.subscribe((id) => heard.push(id));
    successes.succeeded("save");
    stop();
    successes.succeeded("again");
    expect(heard).toEqual(["save"]);
  });
});
