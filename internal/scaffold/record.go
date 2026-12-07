package scaffold

import (
	"fmt"
	"slices"
	"strings"

	"github.com/jwcarman/roux/internal/contract"
)

// record is a record's page: a heading, a Details card of the record's shown fields, and, when a
// command is named, an Edit Dialog whose Form edits a draft of the record and sends its version.
func record(set contract.Set, req Request, things, param string) (Page, error) {
	if param == "" {
		return Page{}, fmt.Errorf("a record's route has one $param: /%s/$%sId", things, strings.TrimSuffix(things, "s"))
	}
	l, err := findLookup(set, req.Lookup)
	if err != nil {
		return Page{}, err
	}
	lookup := l.item
	if len(lookup.Args) != 1 || lookup.Args[0].Type.Kind != contract.ID {
		return Page{}, fmt.Errorf("the %s lookup takes %s: a record's page reads one id from its route", lookup.Name, strings.Join(namesOf(lookup.Args), ", "))
	}
	result := typeOf(l.feature, lookup.Result.Name)
	r := recordPage{feature: l.feature, lookup: lookup, record: result, route: req.Route, things: things, param: param, fixture: result}
	if req.Command != "" {
		c, err := findCommand(set, req.Command)
		if err != nil {
			return Page{}, err
		}
		if err := r.checkEdit(c); err != nil {
			return Page{}, err
		}
		r.edit = &c
		r.fixture = r.answeredAsTaken(c)
	}
	dir := frontendDir(l.feature)
	routes := "frontend/src/routes/_signedIn/" + things
	return Page{
		Files: []File{
			{dir + "/" + lookup.Name + ".surface.json", r.surface()},
			{dir + "/" + lookup.Name + ".binding.ts", []byte(r.binding())},
			{routes + "/$" + param + ".tsx", []byte(routeFile("/_signedIn/"+things+"/$"+param, "../../../", l.feature, lookup.Name, lookup.Permission))},
			{routes + "/-$" + param + ".test.tsx", []byte(r.test())},
		},
		Next: []string{
			"cd frontend && npm run surfaces",
			"then the gates: npm run lint && npm run coverage && npm run build",
		},
	}, nil
}

type recordPage struct {
	feature              contract.Feature
	lookup               contract.Lookup
	record               contract.Type
	edit                 *contract.Command
	route, things, param string
	// fixture is the record as the test's server answers it: each field the edit sends of the kind
	// the command takes (an email where the record says text), so a save of it passes the form's rules.
	fixture contract.Type
}

// answeredAsTaken is the record with each scalar field the edit sends typed as the edit's input.
func (r recordPage) answeredAsTaken(c contract.Command) contract.Type {
	fixture := r.record
	fixture.Fields = slices.Clone(r.record.Fields)
	for i, f := range fixture.Fields {
		for _, in := range r.edited(c) {
			if in.Name == f.Name && f.Type.Kind != contract.Named && !f.Type.List {
				fixture.Fields[i].Type = in.Type
			}
		}
	}
	return fixture
}

// checkEdit refuses a command a record's draft can't send: one without the id and version, or with an
// input the record lacks, or one a page can't offer.
func (r recordPage) checkEdit(c contract.Command) error {
	names := namesOf(c.Input)
	if !slices.Contains(names, "version") {
		return fmt.Errorf(`%s doesn't take version: a record's edit sends the version it was loaded at; add "version": "integer" to its input`, c.Name)
	}
	if !slices.Contains(names, "id") {
		return fmt.Errorf(`%s doesn't take id: a record's edit names the record it changes; add "id": "id" to its input`, c.Name)
	}
	fields := namesOf(r.record.Fields)
	for _, in := range r.edited(c) {
		if !slices.Contains(fields, in.Name) {
			return fmt.Errorf("%s's input %s isn't a field of %s: the draft is a copy of the record; add it to %s or leave it out of the command", c.Name, in.Name, r.record.Name, r.record.Name)
		}
		if _, ok := fieldOf(in.Type); !ok {
			return fmt.Errorf("%s's %s is an id the page can't offer without a choices lookup: draw its Select after scaffolding, or scaffold without --command", c.Name, in.Name)
		}
	}
	return nil
}

// edited is the edit's inputs a person changes: all but the id and version.
func (r recordPage) edited(c contract.Command) []contract.Field {
	var fields []contract.Field
	for _, in := range c.Input {
		if in.Name != "id" && in.Name != "version" {
			fields = append(fields, in)
		}
	}
	return fields
}

func (r recordPage) draft() string { return r.lookup.Name + "Draft" }

// heading is the record's field its heading shows: its name or title, if it has one.
func (r recordPage) heading() string {
	for _, f := range r.record.Fields {
		if (f.Name == "name" || f.Name == "title") && textLike(f.Type) {
			return f.Name
		}
	}
	return ""
}

func (r recordPage) singular() string { return strings.ToLower(wordsOf(r.lookup.Name)) }

func (r recordPage) surface() []byte {
	name := r.lookup.Name
	var title any = wordsOf(name)
	if h := r.heading(); h != "" {
		title = at("/" + name + "/" + h)
	}
	var items []obj
	for _, f := range r.record.Fields {
		if !shown(f) || f.Name == r.heading() {
			continue
		}
		item := obj{{"label", wordsOf(f.Name)}, {"field", f.Name}}
		if format := formatOf(f.Type); format != "" {
			item = append(item, kv{"format", format})
		}
		items = append(items, item)
	}
	details := obj{{"id", "details"}, {"component", "Card"}, {"title", "Details"}, {"child", "record"}}
	if r.edit != nil {
		details = append(details, kv{"actions", []string{"editing"}}, kv{"actionsPlacement", "header"})
	}
	components := []obj{
		{{"id", "root"}, {"component", "Column"}, {"children", []string{"header", "details"}}},
		{{"id", "header"}, {"component", "PageHeader"}, {"title", title}, {"back", obj{{"to", "/" + r.things}, {"label", "All " + strings.ToLower(wordsOf(r.things))}}}},
		details,
		{{"id", "record"}, {"component", "DataList"}, {"record", at("/" + name)}, {"items", items}},
	}
	if r.edit != nil {
		edited := r.edited(*r.edit)
		fields, ids := formFields("edit", "/"+r.draft(), edited)
		components = append(components,
			obj{{"id", "editing"}, {"component", "Dialog"}, {"label", "Edit"}, {"title", "Edit " + r.singular()}, {"adds", false}, {"variant", "outline"}, {"children", []string{"editForm"}}},
		)
		components = append(components, form("editForm", "editFields", ids, "save")...)
		components = append(components, fields...)
		components = append(components, submit("save", "Save", r.edit.Name, "/"+r.draft(), append(namesOf(edited), "version"), kv{"id", at("/" + r.param)}))
	}
	data := obj{{r.param, obj{{"param", r.param}}}, {name, obj{{"query", name}, {"args", obj{{r.lookup.Args[0].Name, "/" + r.param}}}}}}
	if r.edit != nil {
		data = append(data, kv{r.draft(), obj{{"draft", name}}})
	}
	return surfaceOf(name, data, components)
}

func (r recordPage) binding() string {
	name, pascal := r.lookup.Name, pascalOf(r.lookup.Name)
	source := fmt.Sprintf("query(%q, { %s: d.%s })", name, r.lookup.Args[0].Name, r.param)
	var b strings.Builder
	what := "the " + name + " lookup"
	if r.edit != nil {
		what += " and the " + r.edit.Name + " command"
	}
	fmt.Fprintf(&b, "// The %s surface (%s.surface.json) bound to %s.\n", name, name, what)
	b.WriteString("import { bind } from \"../surfaces\";\n")
	fmt.Fprintf(&b, "import type { %sSurface } from \"./%s.surface.gen\";\n\n", pascal, name)
	fmt.Fprintf(&b, "/** One %s, from the route's $%s", r.singular(), r.param)
	if r.edit != nil {
		fmt.Fprintf(&b, "; it is edited in a dialog, a draft of the %s", r.singular())
	}
	b.WriteString(". */\n")
	tools := "d, query, param"
	if r.edit != nil {
		tools = "d, query, draft, param, command"
	}
	fmt.Fprintf(&b, "export const %sBinding = bind<%sSurface>(({ %s }) => ({\n", name, pascal, tools)
	b.WriteString("  data: {\n")
	fmt.Fprintf(&b, "    %s: param(%q),\n", r.param, r.param)
	fmt.Fprintf(&b, "    %s: %s,\n", name, source)
	if r.edit != nil {
		fmt.Fprintf(&b, "    %s: draft(%s),\n", r.draft(), source)
	}
	b.WriteString("  },\n")
	if r.edit != nil {
		b.WriteString("  events: {\n")
		fmt.Fprintf(&b, "    %s: command(%q, (%s) => %s, {\n", r.edit.Name, r.edit.Name, name, name)
		fmt.Fprintf(&b, "      onSuccess: [{ toast: %q }],\n", titleOf(r.singular())+" saved")
		b.WriteString("    }),\n  },\n")
	} else {
		b.WriteString("  events: {},\n")
	}
	b.WriteString("}));\n")
	return b.String()
}

func (r recordPage) test() string {
	name := r.lookup.Name
	path := strings.Replace(r.route, "$"+r.param, name+"-1", 1)
	permissions := []string{constantOf(r.lookup.Permission)}
	if r.edit != nil && r.edit.Permission != r.lookup.Permission {
		permissions = append(permissions, constantOf(r.edit.Permission))
	}
	var b strings.Builder
	b.WriteString("// @vitest-environment jsdom\n")
	if r.edit != nil {
		b.WriteString("import { screen, waitFor, within } from \"@testing-library/react\";\n")
		b.WriteString("import userEvent from \"@testing-library/user-event\";\n")
	} else {
		b.WriteString("import { screen } from \"@testing-library/react\";\n")
	}
	b.WriteString("import { http, HttpResponse } from \"msw\";\n")
	b.WriteString("import { beforeEach, describe, expect, it } from \"vitest\";\n")
	b.WriteString("import { server } from \"@jwcarman/roux-web/testing\";\n")
	fmt.Fprintf(&b, "import type { %s } from \"../../../contract.gen\";\n", r.record.Name)
	sorted := slices.Clone(permissions)
	slices.Sort(sorted)
	fmt.Fprintf(&b, "import { %s } from \"../../../permissions.gen\";\n", strings.Join(sorted, ", "))
	b.WriteString("import { renderRoute } from \"../../../testing/route\";\n\n")
	fmt.Fprintf(&b, "const RECORD: %s = %s;\n\n", r.record.Name, exampleObject(r.feature, r.fixture))
	if r.edit != nil {
		b.WriteString("let sent: unknown[];\n\n")
	}
	b.WriteString("beforeEach(() => {\n")
	if r.edit != nil {
		b.WriteString("  sent = [];\n  document.cookie = \"XSRF-TOKEN=token\";\n")
	}
	b.WriteString("  server.use(\n")
	fmt.Fprintf(&b, "    http.get(\"/api/queries/%s\", () => HttpResponse.json(RECORD)),\n", name)
	if r.edit != nil {
		fmt.Fprintf(&b, "    http.post(\"/api/commands/%s\", async ({ request }) => {\n", r.edit.Name)
		b.WriteString("      sent.push(await request.json());\n")
		b.WriteString("      return HttpResponse.json({ result: { id: RECORD.id }, events: [] });\n    }),\n")
	}
	b.WriteString("  );\n});\n\n")
	fmt.Fprintf(&b, "describe(%q, () => {\n", r.route)
	fmt.Fprintf(&b, "  it(\"shows the %s\", async () => {\n", r.singular())
	fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", path, constantOf(r.lookup.Permission))
	b.WriteString(r.findRecord())
	b.WriteString("  });\n")
	if r.edit != nil {
		edited := r.edited(*r.edit)
		fmt.Fprintf(&b, "\n  it(\"saves an edit at the version the %s was loaded at\", async () => {\n", r.singular())
		fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", path, strings.Join(permissions, ", "))
		b.WriteString(r.findRecord())
		b.WriteString("    await userEvent.click(screen.getByRole(\"button\", { name: \"Edit\" }));\n")
		fmt.Fprintf(&b, "    const dialog = await screen.findByRole(\"dialog\", { name: %q });\n", "Edit "+r.singular())
		b.WriteString("    await userEvent.click(within(dialog).getByRole(\"button\", { name: \"Save\" }));\n")
		body := r.unchanged(edited, []string{fmt.Sprintf("id: %q", name+"-1"), "version: 0"})
		fmt.Fprintf(&b, "    await waitFor(() => expect(sent).toEqual([%s]));\n", body)
		b.WriteString("  });\n")
	}
	b.WriteString("});\n")
	return b.String()
}

// findRecord waits for the record's heading, or, when the heading is a word, for the first field the
// Details card shows as its plain text (a text, a choice, a number). With none, it waits for the
// heading's word.
func (r recordPage) findRecord() string {
	if h := r.heading(); h != "" {
		for _, f := range r.fixture.Fields {
			if f.Name == h {
				return fmt.Sprintf("    expect(await screen.findByRole(\"heading\", { name: %s }, { timeout: 5000 })).toBeInTheDocument();\n",
					tsValue(exampleOf(f.Name, f.Type, asAnswered)))
			}
		}
	}
	for _, kinds := range [][]contract.Kind{{contract.Text, contract.Email, contract.Phone}, {contract.Choice}, {contract.Integer, contract.Number}} {
		for _, f := range r.fixture.Fields {
			if shown(f) && slices.Contains(kinds, f.Type.Kind) {
				return fmt.Sprintf("    expect(await screen.findByText(%s, {}, { timeout: 5000 })).toBeInTheDocument();\n",
					tsValue(fmt.Sprint(exampleOf(f.Name, f.Type, asAnswered))))
			}
		}
	}
	return fmt.Sprintf("    expect(await screen.findByRole(\"heading\", { name: %s }, { timeout: 5000 })).toBeInTheDocument();\n", tsValue(wordsOf(r.lookup.Name)))
}

// unchanged is what an edit saved untouched sends: each field as the record held it, read by its rule.
func (r recordPage) unchanged(inputs []contract.Field, extra []string) string {
	parts := append([]string{}, extra...)
	for _, in := range inputs {
		parts = append(parts, in.Name+": "+expected(in))
	}
	return "{ " + strings.Join(parts, ", ") + " }"
}
