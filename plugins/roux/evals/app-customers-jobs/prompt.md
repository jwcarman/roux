---
tags: [skill-creator]
max_turns: 120
timeout_seconds: 3600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We're a plumbing company. Add our customers and their jobs. Everyone on the team can see customers and jobs; only the owner adds or changes them. We deal in US dollars (`ORG_CURRENCY=USD`).

- A customer has a name (required, at most 80 characters), and optionally an email address and a phone number.
- A **Customers** page lists them in a table, by name, with a search by name, and lets the owner add one. Clicking a customer opens their page.
- A customer's page shows their details, lets the owner edit them, and lists the customer's jobs, soonest first. Each job has a title (required, at most 120 characters), the day it's scheduled for, a price and a status: scheduled, then done. The owner adds a job to the customer from that page and marks a job done.

Other code and tests rely on these names, so keep to them exactly:

- A query `customers` (`GET /api/queries/customers`) answers a page of customers, each `{"id", "name", "email", "phone", "version"}` (an email or phone not given is `null`), sorted by name; its `search` parameter finds customers by name.
- A lookup `customer` (`GET /api/queries/customer?id=<id>`) answers one customer, the same shape; an unknown id is a `404`.
- A command `addCustomer` (`POST /api/commands/addCustomer`) with `{"name", "email", "phone"}` (email and phone optional) adds one; its result is `{"id"}`.
- A command `editCustomer` (`POST /api/commands/editCustomer`) with `{"id", "name", "email", "phone", "version"}` changes one; its result is `{"id"}`. A `version` other than the customer's current one is a `409`.
- A query `customerJobs` (`GET /api/queries/customerJobs?customerId=<id>`) answers a page of that customer's jobs, each `{"id", "title", "scheduledOn", "price", "status", "version"}`, soonest `scheduledOn` first. `scheduledOn` is a date (`2026-12-15`); `price` is `{"minorUnits", "currency"}` (`{"minorUnits": 15000, "currency": "USD"}` is $150.00); `status` is `SCHEDULED` or `DONE`.
- A command `addJob` (`POST /api/commands/addJob`) with `{"customerId", "title", "scheduledOn", "price"}` adds a job, `SCHEDULED`; its result is `{"id"}`.
- A command `completeJob` (`POST /api/commands/completeJob`) with `{"id", "version"}` marks it `DONE`; its result is `{"id"}`. Completing a job that is already done is a `409`.
- A refused input is a `400` whose problem details name its field: a blank or too long `name`, an `email` that isn't an email address, a blank `title`, a negative `price`.
- The Customers page is at `/customers`, linked as "Customers" in the main navigation; a customer's page is at `/customers/<id>`.

About this machine: it has no Docker and no database, and no network, so tests that need a database can't run here. Everything else (building, linting and the other tests) runs.
