---
tags: [skill-creator]
max_turns: 80
timeout_seconds: 2400
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Give every item a priority: low, normal or high. An item added without one is normal. Show the priority as a column of the items list, which can be sorted by it, and let people set it when they add or edit an item.

Other code and tests rely on these names, so keep to them exactly:

- Each row of the `items` query (`GET /api/queries/items`) and the `item` lookup's answer have a `priority`: `"low"`, `"normal"` or `"high"`.
- The `items` query sorts by priority with `sortBy=PRIORITY`, in rank order: ascending is low, normal, high.
- `addItem` (`POST /api/commands/addItem`) takes an optional `priority`; left out, the item is normal.
- `updateItem` (`POST /api/commands/updateItem`) takes an optional `priority`; left out, the item keeps the priority it had.
- A `priority` other than the three is a `400` whose problem details name the field `priority`.

About this machine: it has no Docker and no database, and no network, so tests that need a database can't run here. Everything else (building, linting and the other tests) runs.
