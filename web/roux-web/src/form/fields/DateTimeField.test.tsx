// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { setOrganization, testOrganization } from "../../organization/organization";
import { renderWithProviders } from "../../testing/render";
import { useAppForm } from "../form";

function Harness({ onSubmit, initial }: { onSubmit: (at: string) => void; initial: string }) {
  const form = useAppForm({ defaultValues: { at: initial }, onSubmit: ({ value }) => onSubmit(value.at) });
  return (
    <form.AppForm>
      <form.Form>
        <form.AppField name="at">{(field) => <field.DateTimeField label="Finished at" />}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

const input = () => screen.getByLabelText("Finished at");

async function typeAndSave(onSubmit: (at: string) => void, wall: string) {
  // jsdom's datetime-local takes a whole value at once, as a browser's picker sets it.
  fireEvent.change(input(), { target: { value: wall } });
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  return onSubmit;
}

describe("DateTimeField", () => {
  it("reads a date and time typed as the organization's, and holds the instant", async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<Harness onSubmit={onSubmit} initial="" />);
    expect(input()).toHaveAttribute("type", "datetime-local");

    await typeAndSave(onSubmit, "2026-11-30T09:30");
    expect(onSubmit).toHaveBeenLastCalledWith("2026-11-30T14:30:00.000Z");
    await typeAndSave(onSubmit, "2026-07-01T09:30");
    expect(onSubmit).toHaveBeenLastCalledWith("2026-07-01T13:30:00.000Z");
    // Just after clocks go forward: the offset at the first guess (still winter's) is not the answer's.
    await typeAndSave(onSubmit, "2026-03-08T03:30");
    expect(onSubmit).toHaveBeenLastCalledWith("2026-03-08T07:30:00.000Z");
  });

  it("shows a saved instant as the organization's date and time, whatever the browser's zone", () => {
    setOrganization(testOrganization({ timeZone: "Asia/Tokyo" }));
    renderWithProviders(<Harness onSubmit={vi.fn()} initial="2026-11-30T14:30:00Z" />);
    expect(input()).toHaveValue("2026-11-30T23:30");
  });

  it("holds nothing while empty, and empties when cleared", async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<Harness onSubmit={onSubmit} initial="2026-11-30T14:30:00Z" />);
    expect(input()).toHaveValue("2026-11-30T09:30");

    await typeAndSave(onSubmit, "");
    expect(onSubmit).toHaveBeenLastCalledWith("");
  });
});
