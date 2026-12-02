package scaffold

import (
	"fmt"
	"slices"
	"strings"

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
	var add *contract.Command
	if req.Command != "" {
		c, err := findCommand(set, req.Command)
		if err != nil {
			return Page{}, err
		}
		for _, in := range c.Input {
			if _, ok := fieldOf(in.Type); !ok {
				return Page{}, fmt.Errorf("%s's %s is an id the page can't offer without a choices lookup: draw its SelectField after scaffolding, or scaffold without --command", c.Name, in.Name)
			}
		}
		add = &c
	}
	l := listPage{feature: q.feature, query: query, row: typeOf(q.feature, query.Row), add: add, route: req.Route, things: things}
	dir := frontendDir(q.feature)
	routes := "frontend/src/routes/_signedIn/" + things
	return Page{
		Files: []File{
			{dir + "/" + query.Name + ".surface.json", l.surface()},
			{dir + "/" + query.Name + ".binding.ts", []byte(l.binding())},
			{routes + "/index.tsx", []byte(l.routeSource())},
			{routes + "/-index.test.tsx", []byte(l.test())},
		},
		Next: []string{
			"cd frontend && npm run surfaces",
			fmt.Sprintf(`add to src/shell/nav.ts: { label: %q, to: %q, icon: <a Lucide icon>, permission: %q, description: "<what the page is for>" }`,
				wordsOf(things), "/"+things, query.Permission),
			"then the gates: npm run lint && npm run coverage && npm run build",
		},
	}, nil
}

type listPage struct {
	feature       contract.Feature
	query         contract.Query
	row           contract.Type
	add           *contract.Command
	route, things string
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
	header := []string{"title"}
	var components []obj
	if l.query.Search {
		root = append(root, "search")
	}
	root = append(root, "table")
	if l.add != nil {
		header = append(header, "adding")
	}
	components = append(components,
		obj{{"id", "root"}, {"component", "Column"}, {"children", root}},
		obj{{"id", "header"}, {"component", "Row"}, {"justify", "spaceBetween"}, {"align", "center"}, {"children", header}},
		obj{{"id", "title"}, {"component", "Heading"}, {"text", wordsOf(name)}, {"size", "xl"}},
	)
	if l.add != nil {
		fields, ids := formFields("draft", "/draft", l.add.Input)
		components = append(components,
			obj{{"id", "adding"}, {"component", "Dialog"}, {"label", "New " + l.singular()}, {"title", "Add " + article(l.singular())}, {"children", []string{"addForm"}}},
			obj{{"id", "addForm"}, {"component", "Form"}, {"children", append(ids, "add")}},
		)
		components = append(components, fields...)
		components = append(components, submit("add", "Add", l.add.Name, "/draft", namesOf(l.add.Input)))
	}
	if l.query.Search {
		components = append(components,
			obj{{"id", "search"}, {"component", "Form"}, {"children", []string{"searchField"}}},
			obj{{"id", "searchField"}, {"component", "InputField"}, {"label", "Search"}, {"type", "search"}, {"value", at("/" + l.args() + "/search")}},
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
		{"emptyText", "No " + strings.ToLower(wordsOf(name)) + " yet"},
		{"columns", columns},
	})
	return surfaceOf(name, components)
}

func (l listPage) binding() string {
	name, pascal, args := l.query.Name, pascalOf(l.query.Name), l.args()
	var b strings.Builder
	what := "the " + l.query.Name + " query"
	if l.add != nil {
		what += " and the " + l.add.Name + " command"
	}
	fmt.Fprintf(&b, "// The %s surface (%s.surface.json) bound to %s.\n", name, name, what)
	b.WriteString("import { bind } from \"../surfaces\";\n")
	fmt.Fprintf(&b, "import type { %sSurfaceData, %sSurfaceEvents } from \"./%s.surface.gen\";\n\n", pascal, pascal, name)
	first := []string{}
	if l.query.Search {
		first = append(first, `search: ""`)
	}
	first = append(first, "pageIndex: 0", fmt.Sprintf("sortBy: %q", l.query.DefaultSort), fmt.Sprintf("sortDirection: %q", l.direction()))
	b.WriteString("/** The list's first page, in its default order. */\n")
	fmt.Fprintf(&b, "const FIRST_ARGS = { %s };\n", strings.Join(first, ", "))
	if l.add != nil {
		b.WriteString("/** The add form before anything is typed. */\n")
		fmt.Fprintf(&b, "const EMPTY = %s;\n", tsObject(l.add.Input, func(f contract.Field) string { return tsValue(emptyOf(f.Type)) }))
	}
	tools := "d, query, local"
	if l.add != nil {
		tools += ", command"
	}
	fmt.Fprintf(&b, "\n/** The %s, a page at a time", strings.ToLower(wordsOf(name)))
	if l.add != nil {
		fmt.Fprintf(&b, "; %s is added in a dialog", article(l.singular()))
	}
	b.WriteString(". */\n")
	fmt.Fprintf(&b, "export const %sBinding = bind<%sSurfaceData, %sSurfaceEvents>(({ %s }) => ({\n", name, pascal, pascal, tools)
	b.WriteString("  data: {\n")
	fmt.Fprintf(&b, "    %s: query(%q, {\n", name, name)
	paging := []string{}
	if l.query.Search {
		paging = append(paging, "search")
	}
	for _, p := range append(paging, "pageIndex", "sortBy", "sortDirection") {
		fmt.Fprintf(&b, "      %s: d.%s.%s,\n", p, args, p)
	}
	b.WriteString("    }),\n")
	fmt.Fprintf(&b, "    %s: local(FIRST_ARGS),\n", args)
	if l.add != nil {
		b.WriteString("    draft: local(EMPTY),\n")
	}
	b.WriteString("  },\n")
	if l.add != nil {
		b.WriteString("  events: {\n")
		fmt.Fprintf(&b, "    %s: command(%q, (%s) => %s, {\n", l.add.Name, l.add.Name, camelOf(l.singular()), camelOf(l.singular()))
		fmt.Fprintf(&b, "      onSuccess: [{ reset: d.draft }, { toast: %q }],\n", titleOf(l.singular())+" added")
		b.WriteString("    }),\n")
		b.WriteString("  },\n")
	} else {
		b.WriteString("  events: {},\n")
	}
	b.WriteString("}));\n")
	return b.String()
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
	name, row := l.query.Name, l.row
	permissions := []string{constantOf(l.query.Permission)}
	if l.add != nil && l.add.Permission != l.query.Permission {
		permissions = append(permissions, constantOf(l.add.Permission))
	}
	var b strings.Builder
	b.WriteString("// @vitest-environment jsdom\n")
	if l.add != nil {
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
	if l.add != nil {
		b.WriteString("let sent: unknown[];\n")
	}
	b.WriteString("\nbeforeEach(() => {\n  asked = [];\n")
	if l.add != nil {
		b.WriteString("  sent = [];\n  document.cookie = \"XSRF-TOKEN=token\";\n")
	}
	b.WriteString("  server.use(\n")
	fmt.Fprintf(&b, "    http.get(\"/api/queries/%s\", ({ request }) => {\n", name)
	b.WriteString("      asked.push(new URL(request.url).searchParams);\n")
	b.WriteString("      return HttpResponse.json(pageOf([ROW], {}));\n    }),\n")
	if l.add != nil {
		fmt.Fprintf(&b, "    http.post(\"/api/commands/%s\", async ({ request }) => {\n", l.add.Name)
		b.WriteString("      sent.push(await request.json());\n")
		b.WriteString("      return HttpResponse.json({ result: { id: \"added-1\" }, events: [] });\n    }),\n")
	}
	b.WriteString("  );\n});\n\n")
	fmt.Fprintf(&b, "describe(%q, () => {\n", l.route)
	fmt.Fprintf(&b, "  it(\"lists the %s, a page at a time in their default order\", async () => {\n", strings.ToLower(wordsOf(name)))
	fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", l.route, constantOf(l.query.Permission))
	b.WriteString(findRow(row))
	fmt.Fprintf(&b, "    expect(Object.fromEntries(asked[0])).toMatchObject({ pageIndex: \"0\", sortBy: %q, sortDirection: %q });\n", l.query.DefaultSort, l.direction())
	b.WriteString("  });\n")
	if l.add != nil {
		fmt.Fprintf(&b, "\n  it(\"adds %s\", async () => {\n", article(l.singular()))
		fmt.Fprintf(&b, "    renderRoute(%q, { permissions: [%s] });\n", l.route, strings.Join(permissions, ", "))
		b.WriteString(findRow(row))
		fmt.Fprintf(&b, "    await userEvent.click(screen.getByRole(\"button\", { name: %q }));\n", "New "+l.singular())
		fmt.Fprintf(&b, "    const dialog = await screen.findByRole(\"dialog\", { name: %q });\n", "Add "+article(l.singular()))
		b.WriteString(fill("dialog", l.add.Input))
		b.WriteString("    await userEvent.click(within(dialog).getByRole(\"button\", { name: \"Add\" }));\n")
		fmt.Fprintf(&b, "    await waitFor(() => expect(sent).toEqual([%s]));\n", sentBody(l.add.Input, nil))
		b.WriteString("  });\n")
	}
	b.WriteString("});\n")
	return b.String()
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
