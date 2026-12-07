package scaffold

import (
	"encoding/json"
	"fmt"
	"maps"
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
	data       map[string]map[string]any
	components []component
	byID       map[string]component
	parent     map[string]string
}

func readSurface(file string, content []byte) (surfaceDoc, error) {
	var raw struct {
		ID         string                    `json:"id"`
		Data       map[string]map[string]any `json:"data"`
		Components []component               `json:"components"`
	}
	if err := json.Unmarshal(content, &raw); err != nil {
		return surfaceDoc{}, fmt.Errorf("%s is not a surface's JSON: %w", file, err)
	}
	doc := surfaceDoc{id: raw.ID, data: raw.Data, components: raw.Components, byID: map[string]component{}, parent: map[string]string{}}
	for _, c := range raw.Components {
		doc.byID[c.str("id")] = c
		for _, child := range c.children() {
			doc.parent[child] = c.str("id")
		}
	}
	return doc, nil
}

// boundBy is the component and prop binding the path, the first met; nil when none binds it whole.
func (d surfaceDoc) boundBy(path string) (component, string) {
	for _, c := range d.components {
		for _, prop := range slices.Sorted(maps.Keys(c)) {
			if pathOf(c[prop]) == path {
				return c, prop
			}
		}
	}
	return nil, ""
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
	// more is each other key of the surface's data block a path binds, in the order first met.
	more []dataKey
}

// dataKey is a key of a surface's data block other than the list's query, its args and the add
// form's local: a lookup the server answers, a value the page keeps, or one kept in the URL.
type dataKey struct {
	key string
	// lookup is the lookup filling it, and args how each of its args is read ("phone: d.draft.phone").
	lookup *found[contract.Lookup]
	args   []string
	// local is the value a key the page keeps starts at, by the paths bound under it, and whole its
	// start when a component binds the key itself.
	local map[string]any
	whole any
	// url is the URL's search parameter a key kept in the URL is kept in.
	url string
}

// readList reads a list page's surface against its query and command, refusing what doesn't line
// up with the contract, naming the fix.
func readList(file string, doc surfaceDoc, set contract.Set, query contract.Query, row contract.Type, cmd *contract.Command) (listModel, error) {
	var m listModel
	table, err := listTable(file, doc, query)
	if err != nil {
		return m, err
	}
	if m.columns, err = listColumns(file, table, query, row); err != nil {
		return m, err
	}
	button, err := sendingButton(file, doc, query.Name, cmd)
	if err != nil {
		return m, err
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
	// Every path the surface binds is the query's rows, its args, the form's local, or another key of
	// its data block.
	r := dataReader{file: file, doc: doc, set: set, query: query}
	for _, c := range doc.components {
		for _, p := range pathsIn(map[string]any(c)) {
			if err := m.readPath(r, p, locals); err != nil {
				return m, err
			}
		}
	}
	return m, nil
}

// listTable is the DataTable showing the query's rows, its paging and sorting bound to the query's args.
func listTable(file string, doc surfaceDoc, query contract.Query) (component, error) {
	rows, args := "/"+query.Name, query.Name+"Args"
	var table component
	for _, c := range doc.components {
		if c.str("component") == "DataTable" && pathOf(c["rows"]) == rows {
			table = c
		}
	}
	if table == nil {
		return nil, fmt.Errorf("%s has no DataTable whose rows are %s: bind the table's rows to the %s query's name", file, rows, query.Name)
	}
	for _, prop := range []string{"pageIndex", "sortBy", "sortDirection"} {
		if want := "/" + args + "/" + prop; pathOf(table[prop]) != want {
			return nil, fmt.Errorf("%s: the table's %s is bound to %q: bind it to %s", file, prop, pathOf(table[prop]), want)
		}
	}
	return table, nil
}

// listColumns is the table's columns, each showing one of the row's fields and sorting by one of the
// query's sorts.
func listColumns(file string, table component, query contract.Query, row contract.Type) ([]column, error) {
	var columns []column
	raws, _ := table["columns"].([]any)
	for _, raw := range raws {
		c, _ := raw.(map[string]any)
		col := column{header: component(c).str("header"), field: component(c).str("field"), sort: component(c).str("sort")}
		if !slices.ContainsFunc(row.Fields, func(f contract.Field) bool { return f.Name == col.field }) && len(row.Fields) > 0 {
			return nil, fmt.Errorf("%s: column %q shows %q, which %s doesn't have: show one of its fields (%s)", file, col.header, col.field, row.Name, strings.Join(namesOf(row.Fields), ", "))
		}
		if col.sort != "" && !slices.Contains(query.Sorts, col.sort) {
			fix := "drop the column's sort"
			if s := upperOf(col.sort); slices.Contains(query.Sorts, s) {
				fix = fmt.Sprintf("write %q", s)
			}
			return nil, fmt.Errorf("%s: column %q sorts by %q, which is not one of the %s query's sorts (%s): %s", file, col.header, col.sort, query.Name, strings.Join(query.Sorts, ", "), fix)
		}
		columns = append(columns, col)
	}
	return columns, nil
}

// sendingButton is the one Button sending the command, or nil with no command: every event the
// surface sends must be the command's, sent by a Button (a field bound to the query's args refetches
// the list by itself, with no event).
func sendingButton(file string, doc surfaceDoc, query string, cmd *contract.Command) (component, error) {
	var button component
	for _, c := range doc.components {
		action, _ := c["action"].(map[string]any)
		event, _ := action["event"].(map[string]any)
		name, _ := event["name"].(string)
		if name == "" {
			continue
		}
		switch kind := c.str("component"); {
		case kind != "Button":
			return nil, fmt.Errorf("%s: the %q %s sends %s, but on a list page only the add Form's Button sends an event: remove the %s's action (a field bound to /%sArgs/... refetches the list as it changes)", file, c.str("label"), kind, name, kind, query)
		case cmd == nil:
			return nil, fmt.Errorf("%s: the %q button sends %s: name its command, --command %s", file, c.str("label"), name, name)
		case name != cmd.Name:
			return nil, fmt.Errorf("%s: the %q button sends %s, but the command is %s: name the command %s in the contract (then make generate), or the event %s", file, c.str("label"), name, cmd.Name, name, cmd.Name)
		case button != nil:
			return nil, fmt.Errorf("%s: two buttons send %s (%q and %q): one Form, one solid Button", file, name, button.str("label"), c.str("label"))
		}
		button = c
	}
	if cmd != nil && button == nil {
		return nil, fmt.Errorf("%s has no Button whose action sends %s: give the add Form's solid Button the event %s", file, cmd.Name, cmd.Name)
	}
	return button, nil
}

// dataReader is what reading a list surface's other data keys needs.
type dataReader struct {
	file  string
	doc   surfaceDoc
	set   contract.Set
	query contract.Query
}

// readPath takes one bound path: the query's rows, its args (a search or filter it notes), a local
// the form sends, or another key its data block names.
func (m *listModel) readPath(r dataReader, p string, locals map[string]bool) error {
	args := r.query.Name + "Args"
	seg := segments(p)
	switch {
	case seg[0] == r.query.Name || locals[seg[0]]:
		return nil
	case seg[0] == args && len(seg) == 2:
		return m.readArg(r.file, p, seg[1], r.query)
	default:
		return m.readData(r, p, seg)
	}
}

// readData takes a path under another key of the data block: a lookup, a value the page keeps, or a
// value kept in the URL; a key the block doesn't name, or one a list page can't fill, is refused.
func (m *listModel) readData(r dataReader, p string, seg []string) error {
	key := seg[0]
	source, named := r.doc.data[key]
	if !named {
		return fmt.Errorf(`%s binds %s, which its data block doesn't name: name /%s there ({"local": true} for a value the page keeps, {"query": "<lookup>"} for one the server answers)`, r.file, p, key)
	}
	i := slices.IndexFunc(m.more, func(k dataKey) bool { return k.key == key })
	if i < 0 {
		k, err := m.dataKey(r, key, source)
		if err != nil {
			return err
		}
		m.more = append(m.more, k)
		i = len(m.more) - 1
	}
	if k := &m.more[i]; k.local != nil {
		c, prop := r.doc.boundBy(p)
		if len(seg) == 1 {
			k.whole = startOf(c.str("component"), prop)
		} else {
			setLeaf(k.local, seg[1:], startOf(c.str("component"), prop))
		}
	}
	return nil
}

// dataKey reads what fills one key of the data block, refusing what a list page can't fill.
func (m *listModel) dataKey(r dataReader, key string, source map[string]any) (dataKey, error) {
	name, _ := source["query"].(string)
	switch {
	case name != "":
		args, _ := source["args"].(map[string]any)
		return m.lookupKey(r, key, name, args)
	case source["param"] != nil:
		return dataKey{}, fmt.Errorf("%s binds /%s, the route's $%v: a list page's route has no params; draw the record's page (roux new surface --lookup)", r.file, key, source["param"])
	case source["local"] == true:
		return dataKey{key: key, local: map[string]any{}}, nil
	case source["url"] != nil:
		param, _ := source["url"].(string)
		return dataKey{key: key, url: param}, nil
	case source["argsOf"] != nil:
		return dataKey{}, fmt.Errorf("%s binds /%s, the args of %v: a list page's args are its query's, under /%sArgs", r.file, key, source["argsOf"], r.query.Name)
	case source["draft"] != nil:
		return dataKey{}, fmt.Errorf("%s binds /%s, a draft of %v: a list page has no record to edit; edit it on the record's page (roux new surface --lookup)", r.file, key, source["draft"])
	default:
		return dataKey{}, fmt.Errorf("%s binds /%s, which %v's form sends: a list page sends one command, its add form's (--command)", r.file, key, source["sends"])
	}
}

// lookupKey is a key a lookup fills, each of its args read from the path the data block declares
// for it (args); an optional arg it doesn't declare is left out, and a required one refused.
func (m *listModel) lookupKey(r dataReader, key, name string, args map[string]any) (dataKey, error) {
	if name == r.query.Name || slices.ContainsFunc(r.set.Features, func(f contract.Feature) bool {
		return slices.ContainsFunc(f.Queries, func(q contract.Query) bool { return q.Name == name })
	}) {
		return dataKey{}, fmt.Errorf("%s binds /%s, filled by the %s query: a list page shows its one query, at /%s; bind the table and its paths there", r.file, key, name, r.query.Name)
	}
	l, err := findLookup(r.set, name)
	if err != nil {
		return dataKey{}, fmt.Errorf("%s binds /%s: %w", r.file, key, err)
	}
	k := dataKey{key: key, lookup: &l}
	for _, a := range l.item.Args {
		path, declared := args[a.Name].(string)
		switch {
		case declared:
			k.args = append(k.args, fmt.Sprintf("%s: d%s", a.Name, strings.ReplaceAll(path, "/", ".")))
		case !a.Type.Optional:
			return dataKey{}, fmt.Errorf(`%s binds /%s, which the %s lookup fills, and it takes %s: declare it in the surface's data, "%s": {"query": "%s", "args": {"%s": "/<path>"}}, or make %s optional in the contract`, r.file, key, name, a.Name, key, name, a.Name, a.Name)
		}
	}
	return k, nil
}

// startOf is the value a path the page keeps starts at, by what binds it: no for a yes-or-no, 0 for
// a number, else no text. The binding's type check refuses a wrong one at its local(...).
func startOf(kind, prop string) any {
	switch {
	case prop == "visible", kind == "CheckBox" && prop == "value":
		return false
	case kind == "Slider" && prop == "value":
		return 0
	default:
		return ""
	}
}

// setLeaf puts v at the path under tree, making the objects between; a member bound whole and under
// it is the object its members make.
func setLeaf(tree map[string]any, path []string, v any) {
	if len(path) == 1 {
		if _, ok := tree[path[0]].(map[string]any); !ok {
			tree[path[0]] = v
		}
		return
	}
	next, ok := tree[path[0]].(map[string]any)
	if !ok {
		next = map[string]any{}
		tree[path[0]] = next
	}
	setLeaf(next, path[1:], v)
}

// readArg takes one of the query's args a path binds: paging and sorting, its search, or a filter.
func (m *listModel) readArg(file, p, arg string, query contract.Query) error {
	switch {
	case arg == "pageIndex" || arg == "sortBy" || arg == "sortDirection":
	case arg == "search" && query.Search:
		m.search = true
	case arg == "search":
		return fmt.Errorf("%s binds %s, but the %s query takes no search: give it \"search\": true in the contract, or drop the search field", file, p, query.Name)
	case slices.ContainsFunc(query.Args, func(a contract.Field) bool { return a.Name == arg }):
		if !slices.Contains(m.filters, arg) {
			m.filters = append(m.filters, arg)
		}
	default:
		return fmt.Errorf("%s binds %s, which the %s query doesn't take: its args are %s", file, p, query.Name, strings.Join(append(namesOf(query.Args), "search", "pageIndex", "sortBy", "sortDirection"), ", "))
	}
	return nil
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
	keys, err := s.contextKeys(file, context, cmd)
	if err != nil {
		return s, err
	}
	inputs := map[string]contract.Field{}
	for _, in := range cmd.Input {
		inputs[in.Name] = in
	}
	for _, k := range keys {
		if err := s.readSend(file, k, pathOf(context[k]), inputs[k], editors); err != nil {
			return s, err
		}
	}
	return s, s.allEditedSent(file, editors)
}

// contextKeys is the context's members in the command's order, refusing one it doesn't take and a
// required input it leaves out.
func (s *sending) contextKeys(file string, context map[string]any, cmd contract.Command) ([]string, error) {
	for k := range context {
		if !slices.ContainsFunc(cmd.Input, func(in contract.Field) bool { return in.Name == k }) {
			return nil, fmt.Errorf("%s: the %q button sends %s, which %s doesn't take: its input is %s", file, s.button, k, cmd.Name, strings.Join(namesOf(cmd.Input), ", "))
		}
	}
	var keys []string
	for _, in := range cmd.Input {
		_, sent := context[in.Name]
		switch {
		case sent:
			keys = append(keys, in.Name)
		case !in.Type.Optional && !in.Type.List:
			return nil, fmt.Errorf("%s: the %q button doesn't send %s, which %s takes: add a field for it and send its path as %s", file, s.button, in.Name, cmd.Name, in.Name)
		}
	}
	return keys, nil
}

// readSend takes one input the button sends from path p: a member of the form's one local.
func (s *sending) readSend(file, k, p string, input contract.Field, editors map[string]component) error {
	seg := segments(p)
	if p == "" || len(seg) != 2 {
		return fmt.Errorf("%s: the %q button sends %s from %q: send it from a field's path, /draft/%s", file, s.button, k, p, k)
	}
	if s.local == "" {
		s.local = seg[0]
	} else if seg[0] != s.local {
		return fmt.Errorf("%s: the %q button sends from /%s and /%s: keep the form's fields under one path, /%s", file, s.button, s.local, seg[0], s.local)
	}
	f := formField{input: input, segment: seg[1]}
	if c, ok := editors[p]; ok {
		f.component, f.label = c.str("component"), c.str("label")
	}
	s.sends = append(s.sends, f)
	return nil
}

// allEditedSent refuses a field under the form's local that the button doesn't send.
func (s *sending) allEditedSent(file string, editors map[string]component) error {
	edited := slices.Sorted(maps.Keys(editors))
	for _, p := range edited {
		if seg := segments(p); seg[0] == s.local && !slices.ContainsFunc(s.sends, func(f formField) bool { return f.segment == seg[1] }) {
			return fmt.Errorf("%s: the %q field edits %s, which the %q button doesn't send: send it in the button's context, or drop the field", file, editors[p].str("label"), p, s.button)
		}
	}
	return nil
}
