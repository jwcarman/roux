---
tags: [skill-creator]
max_turns: 80
timeout_seconds: 2400
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Add a Locations page. The owner keeps the school's training locations: each has a name (required, at most 40 characters, unique) and a kind (main dojo, satellite or outdoor). Show them in a table and let the owner add and edit them. Only the owner can see or change locations.

Other code and tests rely on these names, so keep to them exactly:

- A query `locations` (`GET /api/queries/locations`) answers a page of locations, each `{"id", "name", "kind", "version"}`, sorted by name.
- A command `addLocation` (`POST /api/commands/addLocation`) with `{"name", "kind"}` adds one; its result is the new location.
- A command `updateLocation` (`POST /api/commands/updateLocation`) with `{"id", "name", "kind", "version"}` changes one; its result is the location as changed.
- `kind` is `MAIN_DOJO`, `SATELLITE` or `OUTDOOR`.
- A name that is refused (blank, too long, or another location's) is a `400` whose problem details name the field `name`.
- The page is at `/locations`, linked as "Locations" in the main navigation.

About this machine: it has no Docker and no database, and no network, so tests that need a database can't run here. Everything else (building, linting and the other tests) runs.
