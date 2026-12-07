package contract

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

// Declaration is what a contract declares for one name `roux requires` reports: the file, the
// entry as the file writes it, and each of the feature's types it names (through others too), as
// written. It is what the architect edits.
type Declaration struct {
	File        string                     `json:"file"`
	Declaration json.RawMessage            `json:"declaration"`
	Types       map[string]json.RawMessage `json:"types"`
}

// endpoint is a declared query, lookup or command: its feature, the file's section it is in, and the
// types it reads and answers.
type endpoint struct {
	feature *Feature
	section string
	refs    []TypeRef
	// fields are what it holds: a query's page (its rows under data), a lookup's result, args, input.
	fields func() []Field
	// search is whether its args hold search: a query's that searches.
	search bool
}

// find is the endpoint a requirement of kind names: a query, lookup or query's args is a query
// or a lookup of that name; a command a command. nil when no contract declares it.
func find(s Set, kind, name string) *endpoint {
	for i := range s.Features {
		f := &s.Features[i]
		var e *endpoint
		if kind == "command" {
			e = commandIn(f, name)
		} else if e = queryIn(f, kind, name); e == nil {
			e = lookupIn(f, kind, name)
		}
		if e != nil {
			return e
		}
	}
	return nil
}

// commandIn is f's command name; nil when f has none.
func commandIn(f *Feature, name string) *endpoint {
	for _, c := range f.Commands {
		if c.Name == name {
			refs := append(refsOf(c.Input), TypeRef{Kind: Named, Name: c.Result})
			return &endpoint{feature: f, section: "commands", refs: refs, fields: func() []Field { return c.Input }}
		}
	}
	return nil
}

// queryIn is f's query name, holding its args when kind is args, else its page; nil when f has none.
func queryIn(f *Feature, kind, name string) *endpoint {
	for _, q := range f.Queries {
		if q.Name != name {
			continue
		}
		refs := append(refsOf(q.Args), TypeRef{Kind: Named, Name: q.Row})
		fields := func() []Field { return q.Args }
		if kind != "args" {
			fields = func() []Field { return []Field{{Name: "data", Type: TypeRef{Kind: Named, Name: q.Row, List: true}}} }
		}
		return &endpoint{feature: f, section: "queries", refs: refs, fields: fields, search: kind == "args" && q.Search}
	}
	return nil
}

// lookupIn is f's lookup name, holding its args when kind is args, else its result; nil when f has none.
func lookupIn(f *Feature, kind, name string) *endpoint {
	for _, l := range f.Lookups {
		if l.Name != name {
			continue
		}
		fields := func() []Field { return l.Args }
		if kind != "args" {
			fields = func() []Field { return []Field{{Type: l.Result}} }
		}
		return &endpoint{feature: f, section: "lookups", refs: append(refsOf(l.Args), l.Result), fields: fields}
	}
	return nil
}

func refsOf(fields []Field) []TypeRef {
	refs := make([]TypeRef, 0, len(fields))
	for _, f := range fields {
		refs = append(refs, f.Type)
	}
	return refs
}

// Declared is the declaration of the query, lookup, query's args or command a requirement of kind
// names, read from its contract file under root; nil when no contract declares it.
func Declared(root string, s Set, kind, name string) (*Declaration, error) {
	e := find(s, kind, name)
	if e == nil {
		return nil, nil
	}
	data, err := os.ReadFile(filepath.Join(root, e.feature.Path))
	if err != nil {
		return nil, err
	}
	var written map[string]map[string]json.RawMessage
	if err := json.Unmarshal(data, &written); err != nil {
		return nil, err
	}
	d := &Declaration{File: filepath.ToSlash(e.feature.Path), Declaration: written[e.section][name], Types: map[string]json.RawMessage{}}
	named := map[string]Type{}
	for _, t := range e.feature.Types {
		named[t.Name] = t
	}
	var visit func(refs []TypeRef)
	visit = func(refs []TypeRef) {
		for _, r := range refs {
			t, ok := named[r.Name]
			if r.Kind != Named || r.Package != "" || !ok || d.Types[r.Name] != nil {
				continue
			}
			d.Types[r.Name] = written["types"][r.Name]
			visit(refsOf(t.Fields))
		}
	}
	visit(e.refs)
	return d, nil
}

// Missing is each of paths (slash-separated, * a list's items) the declaration of kind and name
// does not hold, sorted; nil when it holds them all or no contract declares it. A field of roux's
// own type (users.Member) or money holds every path under it: their fields are roux's.
func Missing(s Set, kind, name string, paths []string) []string {
	e := find(s, kind, name)
	if e == nil {
		return nil
	}
	held := heldBy(e)
	var missing []string
	for _, p := range paths {
		if !holds(held, p) {
			missing = append(missing, p)
		}
	}
	sort.Strings(missing)
	return missing
}

// heldBy is each path e holds; true when it holds all under it too (money, roux's own types).
func heldBy(e *endpoint) map[string]bool {
	held := map[string]bool{}
	types := map[string]Type{}
	for _, t := range e.feature.Types {
		types[t.Name] = t
	}
	var walk func(path string, r TypeRef)
	walk = func(path string, r TypeRef) {
		if r.List {
			held[path] = false
			path = join(path, "*")
		}
		t, own := types[r.Name]
		held[path] = r.Kind == Money || (r.Kind == Named && !own)
		if r.Kind == Named && own {
			for _, f := range t.Fields {
				walk(join(path, f.Name), f.Type)
			}
		}
	}
	for _, f := range e.fields() {
		walk(f.Name, f.Type)
	}
	if e.search {
		held["search"] = false
	}
	return held
}

func join(path, key string) string {
	if path == "" {
		return key
	}
	return path + "/" + key
}

// holds is whether held has the path, or a path above it that holds all under it ("" is the root:
// a lookup answering roux's own type holds every path).
func holds(held map[string]bool, path string) bool {
	if _, ok := held[path]; ok {
		return true
	}
	for p, all := range held {
		if all && (p == "" || strings.HasPrefix(path, p+"/")) {
			return true
		}
	}
	return false
}

// MissingSorts is each of sorts the query name lacks, sorted; nil when it has them all or no
// contract declares it as a query.
func MissingSorts(s Set, name string, sorts []string) []string {
	for _, f := range s.Features {
		for _, q := range f.Queries {
			if q.Name != name {
				continue
			}
			var missing []string
			for _, sort := range sorts {
				if !slices.Contains(q.Sorts, sort) {
					missing = append(missing, sort)
				}
			}
			slices.Sort(missing)
			return missing
		}
	}
	return nil
}
