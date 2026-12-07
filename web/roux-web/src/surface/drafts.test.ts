import { describe, expect, it } from "vitest";
import type { SurfaceJson } from "../a2ui";
import type { Wiring } from "./bind";
import { copyOf, draftPlans, draftsOfDialogs } from "./drafts";
import { contract } from "./testdata/items.contract";

const at = (path: string) => ({ "@path": path });
const field = (id: string, component: string) => ({ id, component, label: id, value: at(`/jobDraft/${id}`) });

/** A Schedule dialog whose Form edits a job's draft, and a Form in another Dialog editing nothing drafted. */
const surface: SurfaceJson = {
  id: "job",
  data: {},
  components: [
    { id: "root", component: "Column", children: ["scheduling", "other"] },
    { id: "scheduling", component: "Dialog", label: "Schedule", title: "Schedule", children: ["form"] },
    { id: "form", component: "Form", child: "fields", submit: "save", actions: ["save"] },
    { id: "fields", component: "Column", children: ["title", "city"] },
    field("title", "TextField"),
    { id: "city", component: "TextField", label: "City", value: at("/jobDraft/address/city") },
    { id: "save", component: "Button", label: "Save" },
    { id: "other", component: "Dialog", label: "Other", title: "Other", children: ["noteForm"] },
    { id: "noteForm", component: "Form", child: "note", submit: "keep", actions: ["keep"] },
    { id: "note", component: "TextField", label: "Note", value: at("/note") },
    { id: "keep", component: "Button", label: "Keep" },
  ],
};

const wiring: Wiring = {
  contract,
  ports: [],
  urls: [],
  params: [],
  drafts: [{ path: "/jobDraft", query: "job", args: {} }],
  initial: {},
  events: {},
};

describe("a draft's copy of its record", () => {
  it("isTheRecordAsItIs", () => {
    const record = { title: null, at: "14:30:00", price: { minorUnits: 18900, currency: "USD" }, version: 7 };
    const copy = copyOf(record);
    expect(copy).toEqual(record);
    expect(copy).not.toBe(record);
  });

  it("isNothingWhileThereIsNoRecord", () => {
    expect(copyOf(undefined)).toBeUndefined();
    expect(copyOf(null)).toBeUndefined();
  });

  it("isCopiedAgainByEachDialogThatEditsIt", () => {
    const plans = draftPlans(wiring);
    const dialogs = draftsOfDialogs(surface, plans);
    expect([...dialogs.keys()]).toEqual(["scheduling"]);
    expect(dialogs.get("scheduling")?.map((plan) => plan.path)).toEqual(["/jobDraft"]);
  });
});
