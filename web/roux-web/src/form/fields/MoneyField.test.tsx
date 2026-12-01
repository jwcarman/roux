// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Money } from "../../money/money";
import { setOrganization, testOrganization } from "../../organization/organization";
import { renderWithProviders } from "../../testing/render";
import { useAppForm } from "../form";
import { money } from "../rules";
import { moneyInputOf } from "../values";

function Harness({ initial, onSubmit }: { initial: string; onSubmit: (price: Money) => void }) {
  const schema = z.object({ price: money().positive() });
  const form = useAppForm({
    defaultValues: { price: initial },
    validators: { onSubmit: schema },
    onSubmit: ({ value }) => onSubmit(schema.parse(value).price),
  });
  return (
    <form.AppForm>
      <form.Form>
        <form.AppField name="price">{(field) => <field.MoneyField label="Price" />}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

describe("MoneyField", () => {
  it("submits what is typed as minor units", async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<Harness initial="" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText(/^Price/), "150");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ minorUnits: 15000, currency: "USD" }));
  });

  it("shows a mistake under the field", async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<Harness initial="" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText(/^Price/), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Must be an amount")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows the currency's symbol beside the input and starts from a saved amount", () => {
    renderWithProviders(<Harness initial={moneyInputOf({ minorUnits: 15050, currency: "USD" })} onSubmit={vi.fn()} />);

    const symbol = screen.getByText("$");
    // A panel (Chakra's addon) beside the input's start, not an element floating over the input.
    expect(getComputedStyle(symbol).position).not.toBe("absolute");
    expect(symbol.nextElementSibling).toBe(screen.getByLabelText(/^Price/));
    expect(screen.getByLabelText(/^Price/)).toHaveValue("150.50");
    expect(screen.getByLabelText(/^Price/)).toHaveAttribute("inputmode", "decimal");
  });

  it("puts the symbol after the input where the locale writes it after, and reads the locale's amounts", async () => {
    setOrganization(testOrganization({ locale: "de-DE", currency: "EUR" }));
    const onSubmit = vi.fn();
    renderWithProviders(<Harness initial={moneyInputOf({ minorUnits: 15050, currency: "EUR" })} onSubmit={onSubmit} />);

    const input = screen.getByLabelText(/^Price/);
    expect(input).toHaveValue("150,50");
    expect(input.nextElementSibling).toBe(screen.getByText("€"));
    expect(getComputedStyle(screen.getByText("€")).position).not.toBe("absolute");
    await userEvent.clear(input);
    await userEvent.type(input, "1.234,5");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ minorUnits: 123450, currency: "EUR" }));
  });

  it("starts empty without an amount", () => {
    expect(moneyInputOf(null)).toBe("");
    expect(moneyInputOf({ minorUnits: 5, currency: "USD" })).toBe("0.05");
    setOrganization(testOrganization({ currency: "JPY", fractionDigits: 0 }));
    expect(moneyInputOf({ minorUnits: 150, currency: "JPY" })).toBe("150");
  });
});
