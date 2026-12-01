// The eval's hidden check of the customers and jobs API in the case's prompt (its cqrs queries,
// lookup and commands); the agent never sees it. Black box, over HTTP against the running app, so it
// holds whatever the run named its Go code.
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  inboxSnapshot,
  nextSignInLink,
  openDialog,
  openLink,
  ownerEmail,
  signInByLink,
} from "./helpers";

type Customer = { id: string; name: string; email: string | null; phone: string | null; version: number };
type Job = {
  id: string;
  title: string;
  scheduledOn: string;
  price: { minorUnits: number; currency: string };
  status: string;
  version: number;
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

async function asOwner(page: Page, request: APIRequestContext) {
  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  return api(page.context());
}

/** The owner invites someone (a USER, the invitation's default role); they sign in in a browser of their own. */
async function asMember(browser: Browser, page: Page, request: APIRequestContext) {
  const tag = unique();
  const email = `max.${tag}@example.test`;
  await page.goto("/");
  await signInByLink(page, request, ownerEmail);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Users" }).click();
  const seen = await inboxSnapshot(request, email);
  const dialog = await openDialog(page, "Invite user", "Invite a user");
  await dialog.getByLabel("Name").fill(`Max ${tag}`);
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await expect(dialog).toBeHidden();
  const link = await nextSignInLink(request, email, seen);
  const context = await browser.newContext();
  const memberPage = await context.newPage();
  await openLink(memberPage, link);
  await expect(memberPage.getByRole("heading", { name: /^Welcome/, level: 2 })).toBeVisible();
  return api(context);
}

const unique = () => Date.now().toString(36) + Math.floor(Math.random() * 1000);
const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });

async function ok(response: APIResponse) {
  expect(response.status(), await response.text()).toBe(200);
  return response;
}

/** A command's result id, from its answer ({result, events}). */
async function idOf(response: APIResponse) {
  await ok(response);
  return ((await response.json()) as { result: { id: string } }).result.id;
}

async function refusedOn(response: APIResponse, field: string) {
  expect(response.status(), await response.text()).toBe(400);
  const body = (await response.json()) as { errors?: { field?: string }[] };
  expect(body.errors?.some((e) => e.field === field), JSON.stringify(body)).toBe(true);
}

async function customers(who: Api, query = "") {
  const response = await ok(await who.get(`/api/queries/customers?pageSize=100${query}`));
  return ((await response.json()) as { data: Customer[] }).data;
}

async function customer(who: Api, id: string) {
  return (await (await ok(await who.get(`/api/queries/customer?id=${id}`))).json()) as Customer;
}

async function jobs(who: Api, customerId: string) {
  const response = await ok(await who.get(`/api/queries/customerJobs?customerId=${customerId}&pageSize=100`));
  return ((await response.json()) as { data: Job[] }).data;
}

async function addCustomer(owner: Api, name: string, extra: Record<string, unknown> = {}) {
  return idOf(await owner.post("/api/commands/addCustomer", { name, ...extra }));
}

test("the owner adds a customer, who is listed and looked up", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const name = `Hartley ${unique()}`;
  const id = await addCustomer(owner, name, { email: "ann@hartley.example", phone: "+1 513 555 0100" });
  const listed = (await customers(owner)).find((c) => c.id === id);
  expect(listed?.name).toBe(name);
  expect(listed?.email).toBe("ann@hartley.example");
  const one = await customer(owner, id);
  expect(one).toMatchObject({ id, name, email: "ann@hartley.example", phone: "+1 513 555 0100" });
  expect(typeof one.version).toBe("number");
});

test("a customer without an email or phone has them null", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const id = await addCustomer(owner, `Bare ${unique()}`);
  expect(await customer(owner, id)).toMatchObject({ email: null, phone: null });
});

test("customers are sorted by name and searched by name", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const tag = unique();
  for (const name of [`Mid ${tag}`, `Alpha ${tag}`, `Zulu ${tag}`]) await addCustomer(owner, name);
  const names = (await customers(owner)).map((c) => c.name).filter((n) => n.endsWith(tag));
  expect(names).toEqual([`Alpha ${tag}`, `Mid ${tag}`, `Zulu ${tag}`]);
  const found = (await customers(owner, `&search=${encodeURIComponent(`Zulu ${tag}`)}`)).map((c) => c.name);
  expect(found).toEqual([`Zulu ${tag}`]);
});

test("an unknown customer is a 404", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const response = await owner.get("/api/queries/customer?id=00000000-0000-0000-0000-000000000000");
  expect(response.status(), await response.text()).toBe(404);
});

test("the owner edits a customer from the version loaded, and a stale edit is a 409", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const tag = unique();
  const id = await addCustomer(owner, `Before ${tag}`);
  const loaded = await customer(owner, id);
  const edit = { id, name: `After ${tag}`, email: "after@example.test", phone: null, version: loaded.version };
  expect(await idOf(await owner.post("/api/commands/editCustomer", edit))).toBe(id);
  expect(await customer(owner, id)).toMatchObject({ name: `After ${tag}`, email: "after@example.test" });
  const stale = await owner.post("/api/commands/editCustomer", { ...edit, name: `Again ${tag}` });
  expect(stale.status(), await stale.text()).toBe(409);
});

test("a customer's name is required and at most 80 characters, and an email must be one", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  await refusedOn(await owner.post("/api/commands/addCustomer", { name: "   " }), "name");
  const eighty = `E${unique()}`.padEnd(80, "x");
  await addCustomer(owner, eighty);
  await refusedOn(await owner.post("/api/commands/addCustomer", { name: `${eighty}y` }), "name");
  await refusedOn(await owner.post("/api/commands/addCustomer", { name: `Mail ${unique()}`, email: "not-an-email" }), "email");
});

test("the owner adds jobs, listed soonest first with their price and status", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const customerId = await addCustomer(owner, `Jobs ${unique()}`);
  await idOf(await owner.post("/api/commands/addJob", { customerId, title: "Water heater", scheduledOn: "2026-12-20", price: usd(125000) }));
  await idOf(await owner.post("/api/commands/addJob", { customerId, title: "Leaky tap", scheduledOn: "2026-12-15", price: usd(15000) }));
  const listed = await jobs(owner, customerId);
  expect(listed.map((j) => j.title)).toEqual(["Leaky tap", "Water heater"]);
  expect(listed[0]).toMatchObject({ scheduledOn: "2026-12-15", price: usd(15000), status: "SCHEDULED" });
  expect(listed[1].price).toEqual(usd(125000));
});

test("a customer's jobs list holds only their jobs", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const mine = await addCustomer(owner, `Mine ${unique()}`);
  const theirs = await addCustomer(owner, `Theirs ${unique()}`);
  await idOf(await owner.post("/api/commands/addJob", { customerId: theirs, title: "Not mine", scheduledOn: "2026-12-15", price: usd(100) }));
  expect(await jobs(owner, mine)).toEqual([]);
});

test("the owner completes a job, and completing it again is a 409", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const customerId = await addCustomer(owner, `Done ${unique()}`);
  const jobId = await idOf(await owner.post("/api/commands/addJob", { customerId, title: "Drain", scheduledOn: "2026-12-16", price: usd(9900) }));
  const job = (await jobs(owner, customerId)).find((j) => j.id === jobId) as Job;
  expect(await idOf(await owner.post("/api/commands/completeJob", { id: jobId, version: job.version }))).toBe(jobId);
  const done = (await jobs(owner, customerId)).find((j) => j.id === jobId) as Job;
  expect(done.status).toBe("DONE");
  const again = await owner.post("/api/commands/completeJob", { id: jobId, version: done.version });
  expect(again.status(), await again.text()).toBe(409);
});

test("a job needs a title and a price that isn't negative", async ({ page, request }) => {
  const owner = await asOwner(page, request);
  const customerId = await addCustomer(owner, `Rules ${unique()}`);
  await refusedOn(await owner.post("/api/commands/addJob", { customerId, title: "  ", scheduledOn: "2026-12-15", price: usd(100) }), "title");
  await refusedOn(await owner.post("/api/commands/addJob", { customerId, title: "Refund", scheduledOn: "2026-12-15", price: usd(-100) }), "price");
});

test("a member reads customers and jobs but cannot change them", async ({ browser, page, request }) => {
  // asMember signs the owner in on this page to invite them, so the owner's requests come after it.
  const member = await asMember(browser, page, request);
  const owner = api(page.context());
  const customerId = await addCustomer(owner, `Seen ${unique()}`);
  expect((await customers(member)).some((c) => c.id === customerId)).toBe(true);
  await jobs(member, customerId);
  const added = await member.post("/api/commands/addCustomer", { name: `Nope ${unique()}` });
  expect(added.status()).toBe(403);
  const job = await member.post("/api/commands/addJob", { customerId, title: "Nope", scheduledOn: "2026-12-15", price: usd(100) });
  expect(job.status()).toBe(403);
});
