package scaffold

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/jwcarman/roux/internal/contract"
)

// component is one component of a surface as its JSON holds it.
type component map[string]any

func (c component) str(key string) string {
	s, _ := c[key].(string)
	return s
}

// children is every component c holds: its children, its child (a Card's, a Form's) and its actions.
func (c component) children() []string {
	var ids []string
	if id, ok := c["child"].(string); ok {
		ids = append(ids, id)
	}
	for _, key := range []string{"children", "actions"} {
		list, _ := c[key].([]any)
		for _, v := range list {
			if id, ok := v.(string); ok {
				ids = append(ids, id)
			}
		}
	}
	return ids
}

// pathOf is the path a prop is bound to ({"@path": "/draft/name"}), or "".
func pathOf(v any) string {
	if m, ok := v.(map[string]any); ok {
		if p, ok := m["@path"].(string); ok {
			return p
		}
	}
	return ""
}

// pathsIn is every path bound anywhere under v, in the order met.
func pathsIn(v any) []string {
	switch t := v.(type) {
	case map[string]any:
		if p := pathOf(t); p != "" {
			return []string{p}
		}
		var keys []string
		for k := range t {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		var out []string
		for _, k := range keys {
			out = append(out, pathsIn(t[k])...)
		}
		return out
	case []any:
		var out []string
		for _, e := range t {
			out = append(out, pathsIn(e)...)
		}
		return out
	}
	return nil
}

// segments is a path's parts: "/draft/name" is draft, name.
func segments(path string) []string {
	return strings.Split(strings.TrimPrefix(path, "/"), "/")
}

// surfaceDoc is a surface read for what its page binds and shows.
type surfaceDoc struct {
	id         string
	components []component
	byID       map[string]component
	parent     map[string]string
}

func readSurface(file string, content []byte) (surfaceDoc, error) {
	var raw struct {
		ID         string      `json:"id"`
		Components []component `json:"components"`
	}
	if err := json.Unmarshal(content, &raw); err != nil {
		return surfaceDoc{}, fmt.Errorf("%s is not a surface's JSON: %w", file, err)
	}
	doc := surfaceDoc{id: raw.ID, components: raw.Components, byID: map[string]component{}, parent: map[string]string{}}
	for _, c := range raw.Components {
		doc.byID[c.str("id")] = c
		for _, child := range c.children() {
			doc.parent[child] = c.str("id")
		}
	}
	return doc, nil
}

// enclosing is the nearest component of that kind holding id, or nil.
func (d surfaceDoc) enclosing(id, kind string) component {
	for p, ok := d.parent[id]; ok; p, ok = d.parent[p] {
		if c := d.byID[p]; c.str("component") == kind {
			return c
		}
	}
	return nil
}

// column is a DataTable column as the surface draws it.
type column struct{ header, field, sort string }

// formField is an input the form sends: the input, the local's member it is sent from, and the
// field that edits it (component and label, "" when no field does: it is sent as first set).
type formField struct {
	input            contract.Field
	segment          string
	component, label string
}

// sending is the Button that sends the command: its label, the Dialog it sits in (if any), the
// local it reads (draft), and the fields it sends in the order its context lists them.
type sending struct {
	button                   string
	dialogLabel, dialogTitle string
	local                    string
	sends                    []formField
}

// listModel is what a list page's binding and test need, read from its surface.
type listModel struct {
	search  bool
	filters []string
	columns []column
	add     *sending
}

// readList reads a list page's surface against its query and command, refusing what doesn't line
// up with the contract, naming the fix.
func readList(file string, doc surfaceDoc, query contract.Query, row contract.Type, cmd *contract.Command) (listModel, error) {
	var m listModel
	rows, args := "/"+query.Name, query.Name+"Args"
	var table component
	for _, c := range doc.components {
		if c.str("component") == "DataTable" && pathOf(c["rows"]) == rows {
			table = c
		}
	}
	if table == nil {
		return m, fmt.Errorf("%s has no DataTable whose rows are %s: bind the table's rows to the %s query's name", file, rows, query.Name)
	}
	for _, prop := range []string{"pageIndex", "sortBy", "sortDirection"} {
		if want := "/" + args + "/" + prop; pathOf(table[prop]) != want {
			return m, fmt.Errorf("%s: the table's %s is bound to %q: bind it to %s", file, prop, pathOf(table[prop]), want)
		}
	}
	columns, _ := table["columns"].([]any)
	for _, raw := range columns {
		c, _ := raw.(map[string]any)
		col := column{header: component(c).str("header"), field: component(c).str("field"), sort: component(c).str("sort")}
		if !slices.ContainsFunc(row.Fields, func(f contract.Field) bool { return f.Name == col.field }) && len(row.Fields) > 0 {
			return m, fmt.Errorf("%s: column %q shows %q, which %s doesn't have: show one of its fields (%s)", file, col.header, col.field, row.Name, strings.Join(namesOf(row.Fields), ", "))
		}
		if col.sort != "" && !slices.Contains(query.Sorts, col.sort) {
			fix := "drop the column's sort"
			if s := upperOf(col.sort); slices.Contains(query.Sorts, s) {
				fix = fmt.Sprintf("write %q", s)
			}
			return m, fmt.Errorf("%s: column %q sorts by %q, which is not one of the %s query's sorts (%s): %s", file, col.header, col.sort, query.Name, strings.Join(query.Sorts, ", "), fix)
		}
		m.columns = append(m.columns, col)
	}

	// The sending Button: every event the surface sends must be the command's.
	var button component
	for _, c := range doc.components {
		action, _ := c["action"].(map[string]any)
		event, _ := action["event"].(map[string]any)
		name, _ := event["name"].(string)
		if name == "" {
			continue
		}
		switch {
		case cmd == nil:
			return m, fmt.Errorf("%s: the %q button sends %s: name its command, --command %s", file, c.str("label"), name, name)
		case name != cmd.Name:
			return m, fmt.Errorf("%s: the %q button sends %s, but the command is %s: name the command %s in the contract (then make generate), or the event %s", file, c.str("label"), name, cmd.Name, name, cmd.Name)
		case button != nil:
			return m, fmt.Errorf("%s: two buttons send %s (%q and %q): one Form, one solid Button", file, name, button.str("label"), c.str("label"))
		}
		button = c
	}
	if cmd != nil && button == nil {
		return m, fmt.Errorf("%s has no Button whose action sends %s: give the add Form's solid Button the event %s", file, cmd.Name, cmd.Name)
	}

	locals := map[string]bool{}
	if button != nil {
		s, err := readSending(file, doc, button, *cmd)
		if err != nil {
			return m, err
		}
		m.add = &s
		locals[s.local] = true
	}

	// Every path the surface binds is the query's rows, its args, or the form's local.
	for _, c := range doc.components {
		for _, p := range pathsIn(map[string]any(c)) {
			seg := segments(p)
			switch {
			case seg[0] == query.Name || locals[seg[0]]:
			case seg[0] == args && len(seg) == 2:
				switch arg := seg[1]; {
				case arg == "pageIndex" || arg == "sortBy" || arg == "sortDirection":
				case arg == "search" && query.Search:
					m.search = true
				case arg == "search":
					return m, fmt.Errorf("%s binds %s, but the %s query takes no search: give it \"search\": true in the contract, or drop the search field", file, p, query.Name)
				case slices.ContainsFunc(query.Args, func(a contract.Field) bool { return a.Name == arg }):
					if !slices.Contains(m.filters, arg) {
						m.filters = append(m.filters, arg)
					}
				default:
					return m, fmt.Errorf("%s binds %s, which the %s query doesn't take: its args are %s", file, p, query.Name, strings.Join(append(namesOf(query.Args), "search", "pageIndex", "sortBy", "sortDirection"), ", "))
				}
			default:
				return m, fmt.Errorf("%s binds %s, which new surface can't fill: a list page binds /%s, /%s/..., and the paths its Form's button sends", file, p, query.Name, args)
			}
		}
	}
	return m, nil
}

// readSending reads the Button that sends cmd: its context names each input it sends, all read from
// one local, each (but those nothing edits) by a field.
func readSending(file string, doc surfaceDoc, button component, cmd contract.Command) (sending, error) {
	s := sending{button: button.str("label")}
	if d := doc.enclosing(button.str("id"), "Dialog"); d != nil {
		s.dialogLabel, s.dialogTitle = d.str("label"), d.str("title")
	}
	action := button["action"].(map[string]any)
	event := action["event"].(map[string]any)
	context, _ := event["context"].(map[string]any)
	editors := map[string]component{}
	for _, c := range doc.components {
		if p := pathOf(c["value"]); p != "" {
			editors[p] = c
		}
	}
	inputs := map[string]contract.Field{}
	for _, in := range cmd.Input {
		inputs[in.Name] = in
	}
	// The context's members in the command's order, then any it doesn't take.
	var keys []string
	for _, in := range cmd.Input {
		if _, ok := context[in.Name]; ok {
			keys = append(keys, in.Name)
		}
	}
	for k := range context {
		if _, ok := inputs[k]; !ok {
			return s, fmt.Errorf("%s: the %q button sends %s, which %s doesn't take: its input is %s", file, s.button, k, cmd.Name, strings.Join(namesOf(cmd.Input), ", "))
		}
	}
	for _, in := range cmd.Input {
		if _, ok := context[in.Name]; !ok && !in.Type.Optional && !in.Type.List {
			return s, fmt.Errorf("%s: the %q button doesn't send %s, which %s takes: add a field for it and send its path as %s", file, s.button, in.Name, cmd.Name, in.Name)
		}
	}
	for _, k := range keys {
		p := pathOf(context[k])
		seg := segments(p)
		if p == "" || len(seg) != 2 {
			return s, fmt.Errorf("%s: the %q button sends %s from %q: send it from a field's path, /draft/%s", file, s.button, k, p, k)
		}
		if s.local == "" {
			s.local = seg[0]
		} else if seg[0] != s.local {
			return s, fmt.Errorf("%s: the %q button sends from /%s and /%s: keep the form's fields under one path, /%s", file, s.button, s.local, seg[0], s.local)
		}
		f := formField{input: inputs[k], segment: seg[1]}
		if c, ok := editors[p]; ok {
			f.component, f.label = c.str("component"), c.str("label")
		}
		s.sends = append(s.sends, f)
	}
	var edited []string
	for p := range editors {
		edited = append(edited, p)
	}
	slices.Sort(edited)
	for _, p := range edited {
		if seg := segments(p); seg[0] == s.local && !slices.ContainsFunc(s.sends, func(f formField) bool { return f.segment == seg[1] }) {
			return s, fmt.Errorf("%s: the %q field edits %s, which the %q button doesn't send: send it in the button's context, or drop the field", file, editors[p].str("label"), p, s.button)
		}
	}
	return s, nil
}
