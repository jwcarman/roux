import { beforeEach, describe, expect, it } from "vitest";
import type { SurfaceJson } from "../a2ui";
import { setOrganization, testOrganization } from "../organization";
import type { Wiring } from "./bind";
import { copyOf, draftPlans, draftsOfDialogs } from "./drafts";
import { contract } from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });
const field = (id: string, component: string, extra: Record<string, unknown> = {}) => ({
  id,
  component,
  label: id,
  value: at(`/jobDraft/${id}`),
  ...extra,
});

/** A Schedule dialog editing a job's draft with a field of every kind, and a Form on the page editing nothing drafted. */
const surface: SurfaceJson = {
  id: "job",
  components: [
    { id: "root", component: "Column", children: ["scheduling", "noteForm"] },
    { id: "scheduling", component: "Dialog", label: "Schedule", title: "Schedule", children: ["form"] },
    {
      id: "form",
      component: "Form",
      children: [
        "title",
        "at",
        "length",
        "plumber",
        "start",
        "visits",
        "price",
        "urgent",
        "crew",
        "city",
        "fixed",
        "page",
        "said",
      ],
    },
    field("title", "InputField"),
    field("at", "InputField", { type: "time" }),
    field("length", "SelectField", { options: ["30", "60"] }),
    field("plumber", "SelectField", { options: [] }),
    field("start", "DateTimeField"),
    field("visits", "NumberField"),
    field("price", "MoneyField"),
    field("urgent", "CheckboxField"),
    field("crew", "MultiSelectField", { options: [] }),
    { id: "city", component: "InputField", label: "City", value: at("/jobDraft/address/city") },
    { id: "fixed", component: "InputField", label: "Fixed", value: "as written" },
    { id: "page", component: "InputField", label: "Page", value: at("/page/title") },
    field("said", "InputField"),
    { id: "noteForm", component: "Form", children: ["note"] },
    { id: "note", component: "InputField", label: "Note", value: at("/note") },
    { id: "other", component: "Dialog", label: "Other", title: "Other", children: ["noteForm"] },
  ],
};

const wiring: Wiring = {
  contract,
  ports: [],
  urls: [],
  drafts: [{ path: "/jobDraft", query: "job", args: {} }],
  initial: {},
  events: {},
};

describe("a draft's copy of its record", () => {
  beforeEach(() => setOrganization(testOrganization()));

  it("holdsEachFieldAsItsComponentDoesAndEverythingElseAsItIs", () => {
    const plan = draftPlans(surface, wiring).get("/jobDraft");
    const record = {
      title: null,
      at: "14:30:00",
      said: "14:30:00",
      length: 60,
      plumber: null,
      start: null,
      visits: null,
      price: { minorUnits: 18900, currency: "USD" },
      urgent: null,
      crew: null,
      address: { city: null },
      version: 7,
    };
    expect(plan && copyOf(plan, record)).toEqual({
      title: "",
      at: "14:30",
      said: "14:30:00",
      length: "60",
      plumber: "",
      start: "",
      visits: null,
      price: "189.00",
      urgent: false,
      crew: [],
      address: { city: null },
      version: 7,
    });
  });

  it("keepsWhatTheRecordHas", () => {
    const plan = draftPlans(surface, wiring).get("/jobDraft");
    const record = {
      title: "Leak",
      at: "9:00",
      length: false,
      start: "2026-12-01T14:30:00.000Z",
      visits: 2,
      price: null,
      urgent: true,
      crew: ["u1"],
      done: false,
    };
    expect(plan && copyOf(plan, record)).toMatchObject({
      title: "Leak",
      at: "9:00",
      length: "false",
      start: "2026-12-01T14:30:00.000Z",
      visits: 2,
      price: "",
      urgent: true,
      crew: ["u1"],
      done: false,
    });
  });

  it("isNothingWhileThereIsNoRecord", () => {
    const plan = draftPlans(surface, wiring).get("/jobDraft");
    expect(plan && copyOf(plan, undefined)).toBeUndefined();
    expect(plan && copyOf(plan, null)).toBeUndefined();
  });

  it("isCopiedAgainByEachDialogThatEditsIt", () => {
    const plans = draftPlans(surface, wiring);
    const dialogs = draftsOfDialogs(surface, plans);
    expect([...dialogs.keys()]).toEqual(["scheduling"]);
    expect(dialogs.get("scheduling")?.map((plan) => plan.path)).toEqual(["/jobDraft"]);
  });
});
