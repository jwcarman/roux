# The catalog's roadmap

Status: draft for review (2026-11-30)

## Why

The goal is small and medium businesses that are delighted building their apps through Fabio's builders and use them
every day to run their business. A builder writes four files (contract, Go handlers, surface JSON, binding) and no
hand-written React, so everything a business screen needs has to be in the catalog, and come out right and
good-looking on the first try. Today the catalog has 14 components; Roux The Day's Item, Users and parts of
its Items pages are still hand-written because of what's missing.

## The rule

**One catalog component per idea a builder has, not one per Chakra part.** Chakra (3.38) is what roux draws with;
the catalog is what a builder thinks in.

- Chakra's layout parts (Box, Center, Float, Spacer, Bleed, Group, Wrap, ...) fold into Row, Column and Grid.
- Loading, focus, portals and toasts are the runtime's job: Skeleton, Spinner, Loader, Presence, Portal, FocusTrap,
  ClientOnly, Environment, Locale, Show, For, VisuallyHidden, SkipNav, ScrollArea, Toast (a binding step), Format
  (inside the data formats).
- Hints are props, not components: a tooltip or toggle-tip on a field, button or column.
- Where A2UI's standard catalog has the same idea, the component takes its name: CheckBox, ChoicePicker, Tabs,
  Modal, Divider, Image, Icon, DateTimeInput, Slider, List.
- **Every input just works inside a Form** (James: "the magic sauce"). An input is a TanStack Form field: put it in
  a Form and it takes its value from the form, validates with the form's rules and the contract's, shows its
  error and the server's, and submits with it, with nothing for the builder to wire. The same input works in a
  hand-written `useSchemaForm` form, so roux has one set of inputs, not a surface set and a React set.
- An input reuses roux-web's form field when there is one (`form/fields`: CheckboxField, TextAreaField,
  NumberField, MoneyField, RadioGroupField, SelectField, InputField; `FormDialog`), as the surface's InputField and
  SelectField already do, so a surface field and a hand-written one look and validate the same.

## What the catalog has

Column, Row (Chakra Stack), Heading, Text, Card, Stat, Button, DataTable (Table), CardList, Form, InputField,
SelectField, FilterChips, Calendar.

## What it will have

| Kind | Components |
|---|---|
| Inputs | CheckBox, Switch, RadioGroup, choice cards (RadioCard / CheckboxCard), Textarea, NumberInput, money, DateTimeInput (DatePicker), Combobox (searchable, paged picker), pick-several, TagsInput, FileUpload, Slider, RatingGroup, SegmentGroup, Editable (edit a value in place) |
| Showing | Badge / Tag / Status, DataList (label and value), Avatar, Alert, EmptyState, Progress, Timeline, Steps, Image, Link, List, Divider, Clipboard, QrCode |
| Containers | Grid, Tabs, Accordion / Collapsible, Modal (Dialog), Drawer |
| Actions | confirm on Button, Menu (a row's "more"), row selection with an ActionBar ("3 selected · Mark done · Assign"), DownloadTrigger (export) |
| Behaviour | showing a part only when a value holds; route params in bindings; a form that edits what a lookup returned |

Later, when a real app asks: Carousel, TreeView, ColorPicker, PinInput, Splitter, CodeBlock, Marquee, HoverCard,
Popover.

## Order: tiers, each proven on Roux The Day

1. **Tier 1: Roux The Day by the book.** First its foundation, **forms driven by the contract's Zod**: the
   contract generates a Zod schema for every command's input, and carries the limits (`"title": {"type": "text",
   "max": 200}`), so the Go handler, the schema and the form share one rule. A surface Form bound to a command
   validates with that schema; builders never write Zod or `@checks` by hand, and a rule spanning fields is the
   server's to refuse, its error landing under the field. (Today hand-written forms use a hand-written Zod schema
   with hand-copied limits, surface forms use `@checks` in the JSON, and the contract makes types only.) Then what its Item page, Items list and Users pages need: route params, a form
   editing a lookup's answer (with its version and a 409), CheckBox, Textarea, pick-several (choices from a query,
   keeping a chosen-but-retired one, as `AssigneesField` does), visibility, confirm on Button, Link, DataList,
   Badge, Modal with a form (Invite), row selection with an ActionBar and a bulk command (Items: mark done, assign),
   a Stat over the selected rows (as Cable's invoicing total does), and users as a roux-provided screen. Ends with
   no hand-written React in Roux The Day's pages.
2. **Tier 2: the common business inputs.** Switch, RadioGroup, choice cards, NumberInput, money, DateTimeInput,
   Combobox, TagsInput, FileUpload, SegmentGroup, Editable.
3. **Tier 3: showing and organizing.** Tabs, Accordion, Drawer, Grid, Timeline, Steps, Progress, Alert, EmptyState,
   Avatar, Image, List, Menu, Clipboard, DownloadTrigger, tooltips.

Tier 1's Item page drops its "All day" checkbox: a blank Time is all day, as in quick add, so the app has one way
to say it (my call).

Each tier gets its own design and plan; tier 1 is next. Within a tier, page by page: a page becomes a surface, and
each component is shaped by what that page needs.
