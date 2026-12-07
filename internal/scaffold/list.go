package scaffold

import (
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/jwcarman/roux/internal/appfile"
	"github.com/jwcarman/roux/internal/contract"
)

// list is a list page: a heading, a search when the query has one, a sortable paged table of the
// row's shown fields, and an add Dialog when a command is named.
func list(set contract.Set, req Request, things, param string) (Page, error) {
	if param != "" {
		return Page{}, fmt.Errorf("a list's route has no $param: /%s", things)
	}
	q, err := findQuery(set, req.Query)
	if err != nil {
		return Page{}, err
	}
	query := q.item
	for _, a := range query.Args {
		if !a.Type.Optional {
			return Page{}, fmt.Errorf("the %s query takes %s, which the route %s doesn't have: scaffold the list on that record's page, as a Card", query.Name, a.Name, req.Route)
		}
	}
	if len(query.Sorts) == 0 {
		return Page{}, fmt.Errorf("the %s query is in a fixed order (no sorts), and a DataTable sorts: give it sorts, or show it another way (an ActivityList for a history)", query.Name)
	}
	add, err := addCommand(set, req.Command)
	if err != nil {
		return Page{}, err
	}
	l := listPage{feature: q.feature, query: query, row: typeOf(q.feature, query.Row), add: add, route: req.Route, things: things}
	dir := frontendDir(q.feature)
	routes := "frontend/src/routes/_signedIn/" + things
	surfacePath := dir + "/" + query.Name + ".surface.json"
	page := Page{}
	surface := l.surface()
	if req.Existing != nil {
		if kept, ok := req.Existing(surfacePath); ok {
			surface, page.Kept = kept, surfacePath
		}
	}
	doc, err := readSurface(surfacePath, surface)
	if err != nil {
		return Page{}, err
	}
	l.model, err = readList(surfacePath, doc, set, query, l.row, add)
	if err != nil {
		return Page{}, err
	}
	if page.Kept == "" {
		page.Files = append(page.Files, File{surfacePath, surface})
	}
	page.Files = append(page.Files,
		File{dir + "/" + query.Name + ".binding.ts", []byte(l.binding())},
		File{routes + "/index.tsx", []byte(l.routeSource())},
		File{routes + "/-index.test.tsx", []byte(l.test())},
	)
	sidebar, err := addSidebarEntry(&page, req, things, query.Permission)
	if err != nil {
		return Page{}, err
	}
	page.Next = []string{
		"cd frontend && npm run surfaces && npm run build (TanStack Router adds the page to routeTree.gen.ts)",
		sidebar,
		"go tool roux generate (app.gen.ts), then the gates: npm run lint && npm run coverage && npm run build",
	}
	return page, nil
}

// addCommand is the command a list's add Dialog runs, or nil without --command; refused when one of
// its inputs is an id the Dialog could only offer through a choices lookup.
func addCommand(set contract.Set, name string) (*contract.Command, error) {
	if name == "" {
		return nil, nil
	}
	c, err := findCommand(set, name)
	if err != nil {
		return nil, err
	}
	for _, in := range c.Input {
		if _, ok := fieldOf(in.Type); !ok {
			return nil, fmt.Errorf("%s's %s is an id the page can't offer without a choices lookup: draw its Select after scaffolding, or scaffold without --command", c.Name, in.Name)
		}
	}
	return &c, nil
}

// addSidebarEntry puts the list's entry in app.json's sidebar (page.AppJSON), when the request can
// read the app's files, and returns the next step that says what was done.
func addSidebarEntry(page *Page, req Request, things, permission string) (string, error) {
	label := wordsOf(things)
	entry := appfile.NavEntry{Label: label, To: "/" + things, Icon: "list", Permission: permission,
		Description: "The " + strings.ToLower(label) + "."}
	sidebar := fmt.Sprintf(`app.json: the %s sidebar entry has icon "list" and a stand-in description; change both to fit (a Lucide icon name, one sentence)`, label)
	if req.Existing == nil {
		return sidebar, nil
	}
	data, ok := req.Existing("app.json")
	if !ok {
		return "", errors.New("no app.json at the module root: every roux app declares its roles and sidebar there")
	}
	var err error
	page.AppJSON, err = appfile.AddNavEntry(data, entry)
	switch {
	case errors.Is(err, appfile.ErrInSidebar):
		return fmt.Sprintf("app.json's sidebar has %s already (%s): left as it is", label, err), nil
	case err != nil:
		return "", err
	}
	return sidebar, nil
}

type listPage struct {
	feature       contract.Feature
	query         contract.Query
	row           contract.Type
	add           *contract.Command
	route, things string
	// model is the page as its surface draws it: what the binding and test are written from.
	model listModel
}

func (l listPage) args() string { return l.query.Name + "Args" }

// singular is what one row is, in words: from the add command when there is one ("label"), else the
// list's name less a trailing s.
func (l listPage) singular() string {
	if l.add != nil {
		return singularOf(l.add.Name)
	}
	return strings.ToLower(strings.TrimSuffix(wordsOf(l.query.Name), "s"))
}

func (l listPage) surface() []byte {
	name := l.query.Name
	root := []string{"header"}
	var components []obj
	if l.query.Search {
		root = append(root, "search")
	}
	root = append(root, "table")
	header := obj{{"id", "header"}, {"component", "PageHeader"}, {"title", wordsOf(name)}}
	if l.add != nil {
		header = append(header, kv{"actions", []string{"adding"}})
	}
	components = append(components,
		obj{{"id", "root"}, {"component", "Column"}, {"children", root}},
		header,
	)
	if l.add != nil {
		fields, ids := formFields("draft", "/draft", l.add.Input)
		components = append(components,
			obj{{"id", "adding"}, {"component", "Dialog"}, {"label", "New " + l.singular()}, {"title", "Add " + article(l.singular())}, {"children", []string{"addForm"}}},
		)
		components = append(components, form("addForm", "draftFields", ids, "add")...)
		components = append(components, fields...)
		components = append(components, submit("add", "Add", l.add.Name, "/draft", namesOf(l.add.Input)))
	}
	if l.query.Search {
		components = append(components,
			obj{{"id", "search"}, {"component", "TextField"}, {"label", "Search"}, {"value", at("/" + l.args() + "/search")}},
		)
	}
	var columns []obj
	for _, f := range l.row.Fields {
		if !shown(f) {
			continue
		}
		column := obj{{"header", wordsOf(f.Name)}, {"field", f.Name}}
		if format := formatOf(f.Type); format != "" {
			column = append(column, kv{"format", format})
		}
		if slices.Contains(l.query.Sorts, upperOf(f.Name)) {
			column = append(column, kv{"sort", upperOf(f.Name)})
		}
		columns = append(columns, column)
	}
	components = append(components, obj{
		{"id", "table"},
		{"component", "DataTable"},
		{"rows", at("/" + name)},
		{"pageIndex", at("/" + l.args() + "/pageIndex")},
		{"sortBy", at("/" + l.args() + "/sortBy")},
		{"sortDirection", at("/" + l.args() + "/sortDirection")},
		{"emptyText", l.emptyText()},
		{"columns", columns},
	})
	data := obj{{name, obj{{"query", name}}}, {l.args(), obj{{"argsOf", name}}}}
	if l.add != nil {
		data = append(data, kv{"draft", obj{{"sends", l.add.Name}}})
	}
	return surfaceOf(name, data, components)
}

// emptyText is what the table says with no rows: that there are none yet, or, while a search is typed,
// that nothing matches it. "Has text" is required(...): web_core reads text itself as never true.
func (l listPage) emptyText() any {
	words := strings.ToLower(wordsOf(l.query.Name))
	none := "No " + words + " yet"
	if !l.query.Search {
		return none
	}
	search := "/" + l.args() + "/search"
	return []obj{
		{
			{"if", obj{{"@call", "required"}, {"args", obj{{"value", at(search)}}}}},
			{"then", obj{{"@call", "formatString"}, {"args", obj{{"value", "No " + words + " match \"${" + search + "}\""}}}}},
		},
		{{"then", none}},
	}
}

func (l listPage) binding() string {
	name, pascal, args, m := l.query.Name, pascalOf(l.query.Name), l.args(), l.model
	var b strings.Builder
	what := "the " + l.query.Name + " query"
	if m.add != nil {
		what += " and the " + l.add.Name + " command"
	}
	fmt.Fprintf(&b, "// The %s surface (%s.surface.json) bound to %s.\n", name, name, what)
	b.WriteString("import { bind } from \"../surfaces\";\n")
	fmt.Fprintf(&b, "import type { %sSurface } from \"./%s.surface.gen\";\n\n", pascal, name)
	var reads []string
	if m.search {
		reads = append(reads, "search")
	}
	reads = append(reads, m.filters...)
	first := []string{}
	for _, r := range reads {
		first = append(first, r+`: ""`)
	}
	first = append(first, "pageIndex: 0", fmt.Sprintf("sortBy: %q", l.query.DefaultSort), fmt.Sprintf("sortDirection: %q", l.direction()))
	b.WriteString("/** The list's first page, in its default order. */\n")
	fmt.Fprintf(&b, "const FIRST_ARGS = { %s };\n", strings.Join(first, ", "))
	if m.add != nil {
		b.WriteString("/** The add form before anything is typed. */\n")
		parts := make([]string, len(m.add.sends))
		for i, f := range m.add.sends {
			parts[i] = f.segment + ": " + tsValue(emptyOf(f.input.Type))
		}
		fmt.Fprintf(&b, "const EMPTY = { %s };\n", strings.Join(parts, ", "))
	}
	tools := "d, query, local"
	if slices.ContainsFunc(m.more, func(k dataKey) bool { return k.url != "" }) {
		tools += ", url"
	}
	if m.add != nil {
		tools += ", command"
	}
	fmt.Fprintf(&b, "\n/** The %s, a page at a time", strings.ToLower(wordsOf(name)))
	if m.add != nil {
		fmt.Fprintf(&b, "; %s is added in a dialog", article(l.singular()))
	}
	b.WriteString(". */\n")
	fmt.Fprintf(&b, "export const %sBinding = bind<%sSurface>(({ %s }) => ({\n", name, pascal, tools)
	b.WriteString("  data: {\n")
	fmt.Fprintf(&b, "    %s: query(%q, {\n", name, name)
	for _, p := range append(reads, "pageIndex", "sortBy", "sortDirection") {
		fmt.Fprintf(&b, "      %s: d.%s.%s,\n", p, args, p)
	}
	b.WriteString("    }),\n")
	fmt.Fprintf(&b, "    %s: local(FIRST_ARGS),\n", args)
	if m.add != nil {
		fmt.Fprintf(&b, "    %s: local(EMPTY),\n", m.add.local)
	}
	for _, k := range m.more {
		fmt.Fprintf(&b, "    %s: %s,\n", k.key, k.source())
	}
	b.WriteString("  },\n")
	if m.add != nil {
		b.WriteString("  events: {\n")
		fmt.Fprintf(&b, "    %s: command(%q, (%s) => %s, {\n", l.add.Name, l.add.Name, camelOf(l.singular()), camelOf(l.singular()))
		fmt.Fprintf(&b, "      onSuccess: [{ reset: d.%s }, { toast: %q }],\n", m.add.local, titleOf(l.singular())+" added")
		b.WriteString("    }),\n")
		b.WriteString("  },\n")
	} else {
		b.WriteString("  events: {},\n")
	}
	b.WriteString("}));\n")
	return b.String()
}

// source is what fills a key of the data block: its lookup, the value the page keeps (from which
// the page's own code changes it), or the URL's parameter.
func (k dataKey) source() string {
	switch {
	case k.lookup != nil && len(k.args) > 0:
		return fmt.Sprintf("query(%q, { %s })", k.lookup.item.Name, strings.Join(k.args, ", "))
	case k.lookup != nil:
		return fmt.Sprintf("query(%q)", k.lookup.item.Name)
	case k.url != "":
		return fmt.Sprintf("url(%q, \"\")", k.url)
	case len(k.local) == 0 && k.whole != nil:
		return "local(" + tsValue(k.whole) + ")"
	default:
		return "local(" + tsLiteral(k.local) + ")"
	}
}

// tsLiteral is a value as a TypeScript literal, an object's members in name order: { found: false }.
func tsLiteral(v any) string {
	tree, ok := v.(map[string]any)
	if !ok {
		return tsValue(v)
	}
	if len(tree) == 0 {
		return "{}"
	}
	parts := make([]string, 0, len(tree))
	for _, name := range slices.Sorted(maps.Keys(tree)) {
		parts = append(parts, name+": "+tsLiteral(tree[name]))
	}
	return "{ " + strings.Join(parts, ", ") + " }"
}

func (l listPage) routeSource() string {
	return routeFile("/_signedIn/"+l.things+"/", "../../../", l.feature, l.query.Name, l.query.Permission)
}

// routeFile is a route that checks the page's permission and renders its surface.
func routeFile(id, up string, f contract.Feature, name, permission string) string {
	dir := up + strings.TrimPrefix(frontendDir(f), "frontend/src/")
	var b strings.Builder
	b.WriteString("import { createFileRoute } from \"@tanstack/react-router\";\n")
	b.WriteString("import { requirePermission } from \"@jwcarman/roux-web/session\";\n")
	b.WriteString("import { Surface } from \"@jwcarman/roux-web/surface\";\n")
	fmt.Fprintf(&b, "import { %sBinding } from \"%s/%s.binding\";\n", name, dir, name)
	fmt.Fprintf(&b, "import %sSurface from \"%s/%s.surface.json\";\n", name, dir, name)
	fmt.Fprintf(&b, "import { %s } from \"%spermissions.gen\";\n\n", constantOf(permission), up)
	fmt.Fprintf(&b, "export const Route = createFileRoute(%q)({\n", id)
	fmt.Fprintf(&b, "  beforeLoad: ({ context }) => requirePermission(context.me, %s),\n", constantOf(permission))
	fmt.Fprintf(&b, "  component: () => <Surface surface={%sSurface} binding={%sBinding} />,\n", name, name)
	b.WriteString("});\n")
	return b.String()
}

func (l listPage) test() string {
	name, row, m := l.query.Name, l.row, l.model
	permissions := []string{constantOf(l.query.Permission)}
	if m.add != nil && l.add.Permission != l.query.Permission {
		permissions = append(permissions, constantOf(l.add.Permission))
	}
	var b strings.Builder
	b.WriteString("// @vitest-environment jsdom\n")
	if m.add != nil {
		b.WriteString("import { screen, waitFor, within } from \"@testing-library/react\";\n")
		b.WriteString("import userEvent from \"@testing-library/user-event\";\n")
	} else {
		b.WriteString("import { screen } from \"@testing-library/react\";\n")
	}
	b.WriteString("import { http, HttpResponse } from \"msw\";\n")
	b.WriteString("import { beforeEach, describe, expect, it } from \"vitest\";\n")
	b.WriteString("import { pageOf, server } from \"@jwcarman/roux-web/testing\";\n")
	fmt.Fprintf(&b, "import type { %s } from \"../../../contract.gen\";\n", row.Name)
	sorted := slices.Clone(permissions)
	slices.Sort(sorted)
	fmt.Fprintf(&b, "import { %s } from \"../../../permissions.gen\";\n", strings.Join(sorted, ", "))
	b.WriteString("import { renderRoute } from \"../../../testing/route\";\n\n")
	fmt.Fprintf(&b, "const ROW: %s = %s;\n\n", row.Name, exampleObject(l.feature, row))
	b.WriteString("let asked: URLSearchParams[];\n")
	if m.add != nil {
		b.WriteString("let sent: unknown[];\n")
	}
	b.WriteString("\nbeforeEach(() => {\n  asked = [];\n")
	if m.add != nil {
		b.WriteString("  sent = [];\n  document.cookie = \"XSRF-TOKEN=token\";\n")
	}
	b.WriteString("  server.use(\n")
	fmt.Fprintf(&b, "    http.get(\"/api/queries/%s\", ({ request }) => {\n", name)
	b.WriteString("      asked.push(new URL(request.url).searchParams);\n")
	b.WriteString("      return HttpResponse.json(pageOf([ROW], {}));\n    }),\n")
	for _, k := range m.more {
		if k.lookup != nil {
			fmt.Fprintf(&b, "    http.get(\"/api/queries/%s\", () => HttpResponse.json(%s)),\n", k.lookup.item.Name, exampleResult(k.lookup.feature, k.lookup.item.Result))
		}
	}
	if m.add != nil {
		fmt.Fprintf(&b, "    http.post(\"/api/commands/%s\", async ({ request }) => {\n", l.add.Name)
		b.WriteString("      sent.push(await request.json());\n")
		b.WriteString("      return HttpResponse.json({ result: { id: \"added-1\" }, events: [] });\n    }),\n")
	}
	b.WriteString("  );\n});\n\n")
	shownRow := l.shownRow()
	fmt.Fprintf(&b, "describe(%q, () => {\n", l.route)
	fmt.Fprintf(&b, "  it(\"lists the %s, a page at a time in their default order\", async () => {\n", strings.ToLower(wordsOf(name)))
	fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", l.route, constantOf(l.query.Permission))
	b.WriteString(findRow(shownRow))
	fmt.Fprintf(&b, "    expect(Object.fromEntries(asked[0])).toMatchObject({ pageIndex: \"0\", sortBy: %q, sortDirection: %q });\n", l.query.DefaultSort, l.direction())
	b.WriteString("  });\n")
	if m.add != nil {
		container := "document.body"
		fmt.Fprintf(&b, "\n  it(\"adds %s\", async () => {\n", article(l.singular()))
		fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", l.route, strings.Join(permissions, ", "))
		b.WriteString(findRow(shownRow))
		if m.add.dialogLabel != "" {
			container = "dialog"
			fmt.Fprintf(&b, "    await userEvent.click(screen.getByRole(\"button\", { name: %q }));\n", m.add.dialogLabel)
			fmt.Fprintf(&b, "    const dialog = await screen.findByRole(\"dialog\", { name: %q });\n", m.add.dialogTitle)
		}
		b.WriteString(fillFields(container, m.add.sends))
		fmt.Fprintf(&b, "    await userEvent.click(within(%s).getByRole(\"button\", { name: %q }));\n", container, m.add.button)
		fmt.Fprintf(&b, "    await waitFor(() => expect(sent).toEqual([%s]));\n", sentFrom(m.add.sends))
		b.WriteString("  });\n")
	}
	b.WriteString("});\n")
	return b.String()
}

// shownRow is the row as the table shows it: only the fields its columns show, so the test waits
// for a value the page draws.
func (l listPage) shownRow() contract.Type {
	shownRow := contract.Type{Name: l.row.Name}
	for _, c := range l.model.columns {
		for _, f := range l.row.Fields {
			if f.Name == c.field {
				shownRow.Fields = append(shownRow.Fields, f)
			}
		}
	}
	return shownRow
}

// article is a singular with its indefinite article: "a label", "an estimate".
func article(singular string) string {
	if singular != "" && strings.ContainsRune("aeiou", rune(singular[0])) {
		return "an " + singular
	}
	return "a " + singular
}

// camelOf is words as one camel name: "price item" is "priceItem".
func camelOf(words string) string {
	parts := strings.Fields(words)
	for i := 1; i < len(parts); i++ {
		parts[i] = titleOf(parts[i])
	}
	return strings.Join(parts, "")
}

// direction is the order the list opens in: the contract's defaultSortDirection, else ASC.
func (l listPage) direction() string {
	if l.query.DefaultSortDirection == "" {
		return "ASC"
	}
	return l.query.DefaultSortDirection
}
