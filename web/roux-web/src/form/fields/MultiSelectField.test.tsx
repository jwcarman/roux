// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { renderWithProviders } from "../../testing/render";
import { id, list } from "../rules";
import { useAppForm } from "../form";
import { useSchemaForm } from "../schemaForm";
import type { MultiSelectOption } from "./MultiSelectField";

const people: MultiSelectOption[] = [
  { value: "a", label: "Ann Lee" },
  { value: "b", label: "Bo Park" },
  { value: "c", label: "Cara Diaz" },
  { value: "d", label: "Dev Shah", inactive: true },
];

const schema = z.object({ assigneeIds: list(id()).min(1).max(2) });

function Harness({ initial, maxItems }: Readonly<{ initial: string[]; maxItems?: number }>) {
  const form = useSchemaForm({
    schema,
    defaultValues: { assigneeIds: initial },
    mutation: { mutationFn: () => Promise.resolve(null) },
  });
  return (
    <form.AppForm>
      <form.Form>
        <form.AppField name="assigneeIds">
          {(field) => (
            <field.MultiSelectField
              label="Assigned to"
              options={people}
              placeholder="Search people"
              maxItems={maxItems}
            />
          )}
        </form.AppField>
        <form.Subscribe selector={(state) => state.values.assigneeIds}>
          {(value) => <output aria-label="value">{JSON.stringify(value)}</output>}
        </form.Subscribe>
        <button type="button">Elsewhere</button>
      </form.Form>
    </form.AppForm>
  );
}

/** A form with no schema: the field has no rule, so no max and no asterisk. */
function Unruled() {
  const form = useAppForm({ defaultValues: { assigneeIds: ["a", "b", "c"] } });
  return (
    <form.AppForm>
      <form.AppField name="assigneeIds">
        {(field) => <field.MultiSelectField label="Assigned to" options={[...people, { value: "e", label: "Eve" }]} />}
      </form.AppField>
    </form.AppForm>
  );
}

const valueOf = (): unknown => JSON.parse(screen.getByLabelText("value").textContent);
const search = () => screen.getByRole("combobox", { name: /Assigned to/ });
const optionNames = () => screen.queryAllByRole("option").map((option) => option.textContent);

describe("MultiSelectField", () => {
  it("showsEachChoiceAsAChip", () => {
    renderWithProviders(<Harness initial={["a"]} />);

    expect(screen.getByText("Ann Lee")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Ann Lee" })).toBeInTheDocument();
  });

  it("filtersAsYouType", async () => {
    renderWithProviders(<Harness initial={["a"]} />);

    await userEvent.type(search(), "bo");
    expect(optionNames()).toEqual(["Bo Park"]);
    await userEvent.click(screen.getByRole("option", { name: "Bo Park" }));

    expect(valueOf()).toEqual(["a", "b"]);
    expect(screen.getByRole("button", { name: "Remove Bo Park" })).toBeInTheDocument();
    expect(search()).toHaveValue("");
  });

  it("choosesAgainWhatWasRemoved", async () => {
    renderWithProviders(<Harness initial={["a"]} />);

    await userEvent.type(search(), "bo");
    await userEvent.click(screen.getByRole("option", { name: "Bo Park" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Bo Park" }));
    await userEvent.type(search(), "bo");
    await userEvent.click(screen.getByRole("option", { name: "Bo Park" }));

    expect(valueOf()).toEqual(["a", "b"]);
  });

  it("doesNotOfferWhatIsChosenOrInactive", async () => {
    renderWithProviders(<Harness initial={["a"]} />);

    await userEvent.click(search());

    await waitFor(() => expect(optionNames()).toEqual(["Bo Park", "Cara Diaz"]));
  });

  it("anInactiveChoiceShowsAndCanBeRemoved", async () => {
    renderWithProviders(<Harness initial={["d"]} />);

    expect(screen.getByText("Dev Shah (deactivated)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Dev Shah (deactivated)" }));

    expect(valueOf()).toEqual([]);
  });

  it("atItsMaxItOffersNoMore", async () => {
    renderWithProviders(<Harness initial={["a", "b"]} />);

    await userEvent.click(search());
    expect(optionNames()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Remove Bo Park" }));
    await userEvent.click(search());

    await waitFor(() => expect(optionNames()).toEqual(["Bo Park", "Cara Diaz"]));
  });

  it("takesItsMaxFromItsPropOverTheRule", async () => {
    renderWithProviders(<Harness initial={["a"]} maxItems={1} />);

    await userEvent.click(search());

    expect(optionNames()).toEqual([]);
  });

  it("offersEveryOptionLeftWhenItsRuleHasNoMax", async () => {
    renderWithProviders(<Unruled />);

    await userEvent.click(search());

    expect(optionNames()).toEqual(["Eve"]);
  });

  it("typedTextThatIsNotChosenIsDropped", async () => {
    renderWithProviders(<Harness initial={["a"]} />);

    await userEvent.tab();
    await userEvent.keyboard("zz");
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));

    expect(valueOf()).toEqual(["a"]);
    expect(search()).toHaveValue("");
  });

  it("aChosenValueWithNoOptionShowsItsValue", async () => {
    renderWithProviders(<Harness initial={["gone"]} />);

    expect(screen.getByText("gone")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove gone" }));

    expect(valueOf()).toEqual([]);
  });

  it("choosesAndRemovesByKeyboard", async () => {
    renderWithProviders(<Harness initial={[]} />);

    await userEvent.tab();
    expect(search()).toHaveFocus();
    await userEvent.keyboard("ca");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(valueOf()).toEqual(["c"]);

    screen.getByRole("button", { name: "Remove Cara Diaz" }).focus();
    await userEvent.keyboard("{Enter}");

    expect(valueOf()).toEqual([]);
  });

  it("showsTheRuleAndItsMessage", async () => {
    renderWithProviders(<Harness initial={["a"]} />);

    expect(screen.getByText("Assigned to").closest("label")).toHaveTextContent("*");
    await userEvent.click(screen.getByRole("button", { name: "Remove Ann Lee" }));
    await userEvent.click(search());
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));

    expect(await screen.findByText("Must not be empty")).toBeInTheDocument();
  });
});
