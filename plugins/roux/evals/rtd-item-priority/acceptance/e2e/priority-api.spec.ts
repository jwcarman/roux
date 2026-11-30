// The eval's hidden check of the priority the case's prompt adds to Roux The Day's items; the agent
// never sees it. Black box, over HTTP against the running app, so it holds whatever the run named
// its Go code.
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { ownerEmail, signInByLink } from "./helpers";

type Row = { id: string; title: string; priority?: string };
type Detail = Row & {
  day: string;
  at: string | null;
  notes: string;
  version: number;
  assignees: { id: string }[];
};

/** Requests as the person signed in on the page, with the CSRF header roux asks of a change. */
function api(context: BrowserContext) {
  const csrf = async () => {
    const cookie = (await context.cookies()).find((c) => c.name === "XSRF-TOKEN");
    return cookie ? { "X-XSRF-TOKEN": cookie.value } : {};
  };
  return {
    get: (path: string) => context.request.get(path),
    post: async (path: string, data: unknown) =>
      context.request.post(path, { data, headers: await csrf() }),
  };
}

type Api = ReturnType<typeof api>;

async function asOwner(page: Page, request: APIRequestContext): Promise<Api> {
  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  return api(page.context());
}

const unique = () => Date.now().toString(36) + Math.floor(Math.random() * 1000);

async function add(owner: Api, data: Record<string, unknown>): Promise<string> {
  const response = await owner.post("/api/commands/addItem", data);
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { result: { id: string } }).result.id;
}

async function detail(owner: Api, id: string): Promise<Detail> {
  const response = await owner.get(`/api/queries/item?id=${id}`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as Detail;
}

/** The whole item as updateItem takes it, from its detail, with the changes given. */
function edit(d: Detail, changes: Record<string, unknown>) {
  return {
    id: d.id,
    title: d.title,
    notes: d.notes,
    day: d.day,
    at: d.at,
    assigneeIds: d.assignees.map((a) => a.id),
    version: d.version,
    ...changes,
  };
}

async function rows(owner: Api, query: string): Promise<Row[]> {
  const response = await owner.get(`/api/queries/items?pageSize=100&${query}`);
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { data: Row[] }).data;
}

async function priorityIsRefused(response: APIResponse) {
  expect(response.status(), await response.text()).toBe(400);
  const body = (await response.json()) as { errors?: { field?: string }[] };
  expect(body.errors?.some((e) => e.field === "priority"), JSON.stringify(body)).toBe(true);
}

test("an item added without a priority is normal, in the list and the lookup", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const title = `Plain ${unique()}`;
  const id = await add(owner, { title });
  expect((await detail(owner, id)).priority).toBe("normal");
  const row = (await rows(owner, `search=${encodeURIComponent(title)}`)).find((r) => r.id === id);
  expect(row?.priority).toBe("normal");
});

test("an item added with a priority keeps it", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const title = `Urgent ${unique()}`;
  const id = await add(owner, { title, priority: "high" });
  expect((await detail(owner, id)).priority).toBe("high");
  const row = (await rows(owner, `search=${encodeURIComponent(title)}`)).find((r) => r.id === id);
  expect(row?.priority).toBe("high");
});

test("an edit sets the priority", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const id = await add(owner, { title: `Edited ${unique()}` });
  const response = await owner.post("/api/commands/updateItem", edit(await detail(owner, id), { priority: "low" }));
  expect(response.status(), await response.text()).toBe(200);
  expect((await detail(owner, id)).priority).toBe("low");
});

test("an edit without a priority keeps the one the item had", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const id = await add(owner, { title: `Kept ${unique()}`, priority: "high" });
  const response = await owner.post("/api/commands/updateItem", edit(await detail(owner, id), { title: `Renamed ${unique()}` }));
  expect(response.status(), await response.text()).toBe(200);
  expect((await detail(owner, id)).priority).toBe("high");
});

test("the list sorts by priority in rank order, both ways", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const tag = unique();
  for (const priority of ["normal", "high", "low"]) {
    await add(owner, { title: `Ranked ${priority} ${tag}`, priority });
  }
  const mine = (all: Row[]) => all.filter((r) => r.title.endsWith(tag)).map((r) => r.priority);
  const search = `search=${encodeURIComponent(tag)}`;
  expect(mine(await rows(owner, `${search}&sortBy=PRIORITY&sortDirection=ASC`))).toEqual(["low", "normal", "high"]);
  expect(mine(await rows(owner, `${search}&sortBy=PRIORITY&sortDirection=DESC`))).toEqual(["high", "normal", "low"]);
});

test("adding with a priority outside the three is refused on the priority field", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  await priorityIsRefused(await owner.post("/api/commands/addItem", { title: `Bad ${unique()}`, priority: "urgent" }));
});

test("editing to a priority outside the three is refused on the priority field", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const id = await add(owner, { title: `Bad edit ${unique()}` });
  await priorityIsRefused(
    await owner.post("/api/commands/updateItem", edit(await detail(owner, id), { priority: "HIGH" })),
  );
});

test("the existing sorts still work", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const tag = unique();
  for (const title of [`Beta ${tag}`, `Alpha ${tag}`]) {
    await add(owner, { title });
  }
  const titles = (await rows(owner, `search=${encodeURIComponent(tag)}&sortBy=TITLE&sortDirection=ASC`)).map(
    (r) => r.title,
  );
  expect(titles).toEqual([`Alpha ${tag}`, `Beta ${tag}`]);
});
