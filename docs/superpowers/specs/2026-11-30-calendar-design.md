# Calendar: a catalog primitive for items over time

## Intent

Apps on roux keep things that happen on days: Roux The Day's items, a school's classes, a shop's
bookings. Today a screen that shows them over time is hand-written React (Roux The Day's Week page),
with a hand-written API client and zod schema (`items.ts`) restating the contract. That is the last
place in Roux The Day where a change to the contract can drift silently.

The Calendar is one catalog primitive that draws any query's rows over time, in the views people
know from calendar apps. A surface uses it like a `DataTable`, an agent learns it once, and the Week
page becomes a surface, retiring its half of `items.ts`.

## Goals

- One primitive, `Calendar`, with five views: **Day**, **Work week** (Monday to Friday), **Week**,
  **Month**, **Agenda** (today's Week page: a row per day).
- Two layouts for Day, Work week and Week: **stacked** (a column a day, items in time order, all-day
  first) and **time grid** (hours down the side, an item at its time, all-day items in a strip).
- The author chooses which views and layouts a screen offers; when it offers more than one, the
  person switches between them.
- The calendar's position (the day, the view, the layout) is data at paths: its own buttons write
  it, and so can the app. The app can turn the buttons off and drive it entirely.
- The person sees every item in the range, never a pager.
- Roux The Day's Week page becomes a surface on it.

## Non-goals (this round)

- End times and durations: a time-grid item fills one hour. An `end` prop comes when an app has end
  times.
- Making or moving items from the calendar (click a slot to add, drag to move or resize).
- Recurring items, items that span several days, a week that starts on a day other than Monday,
  working days other than Monday to Friday.
- Roux The Day's item page as a surface (detail surfaces, a multi-select, a checkbox, a textarea,
  delete with confirm): the next project, which retires the rest of `items.ts`.

## Anti-goals

- A second way to put a calendar on a screen. The React component is the primitive's renderer, not
  a component apps use: a feature's screen uses the primitive.
- State the app can't see or set: no position kept inside the component.
- Silently dropping items: a range past the fetch cap says so on screen.

## Approaches

Considered:

- **Three components** (`WeekList`, `WeekLanes`, a `Week` that switches between them): simple each,
  but near-identical props under three names, the docs three times over, and three ways to draw a
  week. Rejected: roux has one way per task.
- **One component, a view and layout each fixed by the author:** simplest, but the person can't
  switch, and James wants both layouts usable "for different reasons".
- **One component whose `views` and `layouts` are lists (chosen):** one entry fixes it, two or more
  give the person a switch, the first the default. One name, one pattern for both choices, and a
  new view later is a new value, not a new component.

## The design

### The surface

```json
{
  "id": "calendar",
  "component": "Calendar",
  "rows": { "@path": "/items" },
  "views": ["week", "workWeek", "day", "month", "agenda"],
  "layouts": ["stacked", "timeGrid"],
  "date": { "@path": "/calendar/date" },
  "view": { "@path": "/calendar/view" },
  "layout": { "@path": "/calendar/layout" },
  "from": { "@path": "/itemsArgs/from" },
  "to": { "@path": "/itemsArgs/to" },
  "day": "day",
  "time": "at",
  "title": "title",
  "badge": { "field": "status", "tones": { "Done": "success" } },
  "link": { "to": "/items/$itemId", "params": { "itemId": "id" } },
  "emptyText": "Nothing planned"
}
```

- `rows`: a query's answer. `day` names a date field of the row, `time` an optional time field (no
  time, or none named: all day), `title` the text shown. `badge` and `link` mean what they mean on a
  `DataTable` column (the badge's tone also colours the item). Fields are checked against the row
  type, as a `DataTable`'s are.
- `views`: some of `day`, `workWeek`, `week`, `month`, `agenda`. `layouts`: some of `stacked`,
  `timeGrid`; it applies to Day, Work week and Week (Month and Agenda each have one look). One entry
  fixes it and shows no switch; more show a switch (a segmented control in the toolbar), the first
  the default.
- `date`: an ISO date in the period shown. `view` and `layout`: the one shown. The calendar writes
  all three when the person moves or switches; anything else may write them too (another field, an
  event, the binding's starting value).
- `from` and `to`: the first and last day shown, which the calendar works out from `date` and the
  view and writes; the query reads them as args. Day: the day. Work week: Monday to Friday. Week and
  Agenda: Monday to Sunday. Month: the whole grid, the Monday on or before the 1st to the Sunday on
  or after the last day.
- An empty `date` means the organization's today: the binding may start it at `""`, since a
  binding has no today of its own, and the calendar writes the real date on its first render.
- The query never runs over an unset range: the calendar works out `from` and `to` before its query
  is first fetched, so a first render doesn't fetch every item and then the week. *(How is the
  builder's: the runtime may hold a Calendar's query until both are set.)*
- `navigation` (optional, default `true`): `false` hides previous / Today / next, for an app that
  drives the calendar itself or a fixed glance.
- Always bound: `rows`, `date`, `from`, `to`; `view` when `views` has more than one entry, `layout`
  when `layouts` does. `npm run surfaces` refuses a Calendar without them, naming the fix, as it
  refuses a `DataTable` without `pageIndex`.

### What each view looks like

(Mockups: `.superpowers/brainstorm/`, the screens sent 2026-11-30.)

- Toolbar, every view: previous, Today, next; the range (`Nov 30 – Dec 6, 2026`, `December 2026`,
  `Monday, November 30, 2026`); the view switch and the layout switch when offered.
- **Stacked** (Day, Work week, Week): a column a day with its weekday and date, today marked; items
  in time order, all-day ones first, each its time and title, a link when `link` is given, coloured
  by its badge's tone; an empty day shows `emptyText`. Weekends shaded in Week.
- **Time grid** (Day, Work week, Week): hours down the side, all-day items in a strip on top; an
  item fills its hour; items in the same hour sit side by side; it opens scrolled to 08:00, or to the
  earliest item if that is earlier.
- **Month:** a 7-column grid of the whole weeks, days outside the month faded, today marked; cells
  one height; a cell shows the items that fit, then "+N more", which sets the view to Day on that
  date. (Chosen over cells that grow and dots-only; dots are the phone form below.)
- **Agenda:** today's Week page: a row per day, its weekday and date on the left (Today badged),
  its items by time, or `emptyText`.
- A day's heading in Week, Work week and Month sets the view to Day on that date (when `day` is
  among `views`).
- Narrow screens (below Chakra's `md`): Week and Work week draw as Agenda; Month as dots and a
  count per day. *(My call: lanes and titles don't fit a phone.)*
- "Today" is the organization's today (`useToday`), as on the Week page now.

### Every item in the range

When a query's answer feeds a Calendar's `rows`, the surface runtime fetches every page of it (the
largest page size, until `hasNext` is false) and gives the calendar one list; the binding writes
nothing different. The fetch stops at a cap *(my call: 10 pages, 1,000 items; a constant beside
`MAX_PAGES`)*, and the calendar then shows "Showing the first 1,000 items" instead of failing. The
range refetches as any query does: on a change to `from` or `to`, and after a command whose events
the query `dependsOn`. The calendar shows the surface's skeleton until the whole range has answered.

The runtime checks the binding as it does a `DataTable`'s: a Calendar whose query doesn't read
`from` and `to` throws on render, naming the fix ("calendar writes from to /itemsArgs/from, but the
items query doesn't read it: pass from: d.itemsArgs.from to query("items", ...)").

### Keeping the place in the URL

Surfaces keep no state in the URL today, so a calendar surface would forget its week on refresh,
and a link couldn't open a given week, which Roux The Day's Week page does now. The binding gets a
source like `local` whose value lives in a URL search parameter: `url("week", today)`, read on
load, written on change (replacing the history entry for a switch, pushing one for a move, so Back
goes to the previous week). *(My call on the name and the history rule; the builder may find a
better name in the binding's vocabulary.)* Any surface can use it; tables could keep their page and
sort the same way later.

### How it is built

Three layers in roux-web. The catalog defines what a Calendar is; a React component renders it
(as `TableView` renders a `DataTable`):

1. **Date logic**, plain functions with no React: the range for a view and a date; the month grid's
   weeks; items grouped by day and ordered; the time grid's placement (columns for items sharing an
   hour). Unit-tested to roux-web's 100% coverage and mutation score.
2. **The renderer**: a React component (`CalendarView`), Chakra like the rest, with plain props and
   callbacks (`items`, `date`, `view`, `layout`, `onDateChange`, ...), tested with React Testing
   Library. It is how the catalog's Calendar is drawn, and nothing else: internal to roux-web, not
   exported, so a feature has one way to show a calendar (the primitive) and roux one less name to
   document. *(My call; exported later only if one of roux's own pages needs it.)*
3. **The catalog primitive**: `Calendar` in `a2ui/primitives.ts` (props, rules, the description an
   agent reads: what a Calendar is), its adapter in `surface/components/` handing the bound paths to
   the renderer, and the runtime's every-page fetch, binding check and `url` source.

Docs change together (CLAUDE.md): the guides and the skill (`surfaces.md`'s catalog, a calendar
section beside `lists.md`'s tables), both `a2ui-catalog` docs, and every new exported name
(`check-guides.mjs`).

### Roux The Day

The Week page becomes a surface: `week.surface.json` with one Calendar (all five views, `stacked`;
`timeGrid` added when it lands), its binding reading `from`, `to` and the assignee filter into the
`items` query, the place kept in the URL. `WeekPage.tsx`, `week.ts` and `weekQuery` and `WEEK_LIMIT`
in `items.ts` go, with their tests; its e2e spec (`week.spec.ts`) is rewritten to the new screen.
The "Mine / Everyone" filter stays, as a `SelectField` (or the filter control surfaces have) bound
to the query's `assignee` arg.

## Order

1. Layers 1 to 3 with the **stacked** layout, **Agenda**, **Month** and the views over them; the
   every-page fetch, the binding check, the `url` source; docs and the skill.
2. Roux The Day's Week page on it.
3. The **time grid** layout, behind the same `layouts` prop: nothing an app wrote changes.
4. *(Next project)* Roux The Day's item page as a surface, retiring the rest of `items.ts`.

Each step ends green on every gate (CLAUDE.md's list) and is screenshotted for James before its
gates are polished (visual changes are reviewed first).

## Left to the builder

The component's internal structure; the exact Chakra styling within the mockups; the `url` source's
name if a better one fits the binding; the wording of refusals and descriptions (each names the
fix); how the runtime marks a query as every-page internally.
