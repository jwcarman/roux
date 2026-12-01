package contract

import (
	"bytes"
	"cmp"
	"encoding/json"
	"fmt"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/page"
)

// rouxTypes are roux's own types a contract may name, by package.
var rouxTypes = map[string][]string{"activity": {"Entry"}, "users": {"Member"}}

// packageOf is the package name of the Go files in dir (tests aside).
func packageOf(dir string) (string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(token.NewFileSet(), filepath.Join(dir, name), nil, parser.PackageClauseOnly)
		if err != nil {
			return "", err
		}
		return f.Name.Name, nil
	}
	return "", fmt.Errorf("there is no Go package beside it: put the contract in its feature's package directory")
}

// strict decodes data into v, refusing members v does not have.
func (r *reader) strict(where string, data []byte, v any) bool {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		if quoted, ok := strings.CutPrefix(err.Error(), "json: unknown field "); ok {
			r.bad(where, "unknown key %s", quoted)
		} else {
			r.bad(where, "%v", err)
		}
		return false
	}
	return true
}

type member struct {
	key   string
	value json.RawMessage
}

// object reads a JSON object's members in the file's order; nil or absent is none.
func (r *reader) object(where string, data json.RawMessage) []member {
	if len(data) == 0 || string(data) == "null" {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		r.bad(where, "must be an object")
		return nil
	}
	var out []member
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			r.bad(where, "%v", err)
			return out
		}
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			r.bad(where, "%v", err)
			return out
		}
		out = append(out, member{key: t.(string), value: value})
	}
	return out
}

// endpoint decodes one query, lookup or command and checks its name.
func (r *reader) endpoint(kind string, kv member, v any) bool {
	where := kind + " " + kv.key
	if !camel.MatchString(kv.key) {
		r.bad(where, "endpoint names are camelCase (addItem)")
	}
	return r.strict(where, kv.value, v)
}

// opener checks what opens an endpoint: a permission, or for whoever holds an emailed link, a link.
func (r *reader) opener(where, permission, link string) {
	switch {
	case permission != "" && link != "":
		r.bad(where, `it has a permission and a link: a link endpoint is for whoever holds the link, signed in or not, so keep "link" or "permission"`)
	case permission == "" && link == "":
		r.bad(where, `it names no permission: give it "permission" (items.read), or "link" (estimate) for whoever holds an emailed link`)
	case link != "" && (len(link) > 50 || !linkKind.MatchString(link)):
		r.bad(where, "link %q is a kind of link: a lower-case word of at most 50 characters (estimate)", link)
	}
}

// fields reads an object of field types; limits says whether a field may carry min and max (a command's input).
func (r *reader) fields(where string, data json.RawMessage, limits bool) []Field {
	var out []Field
	for _, kv := range r.object(where, data) {
		at := where + " field " + kv.key
		if !camel.MatchString(kv.key) {
			r.bad(at, "field names are camelCase (assigneeIds)")
		}
		var word string
		if err := json.Unmarshal(kv.value, &word); err == nil {
			out = append(out, Field{Name: kv.key, Type: r.typeRef(at, word)})
			continue
		}
		var c choiceJSON
		if bytes.Contains(kv.value, []byte(`"choice"`)) {
			if r.strict(at, kv.value, &c) {
				if len(c.Choice) == 0 {
					r.bad(at, "a choice needs at least one word")
				}
				out = append(out, Field{Name: kv.key, Type: TypeRef{Kind: Choice, Choice: c.Choice, Optional: c.Optional}})
			}
			continue
		}
		if bytes.Contains(kv.value, []byte(`"type"`)) || bytes.Contains(kv.value, []byte(`"min"`)) || bytes.Contains(kv.value, []byte(`"max"`)) {
			if ref, ok := r.limited(at, kv.value, limits); ok {
				out = append(out, Field{Name: kv.key, Type: ref})
			}
			continue
		}
		r.bad(at, "a field's type is a word (text, id, date?, ItemRow[]), a choice, or {\"type\": ..., \"max\": ...}; name the object in \"types\" and use its name")
	}
	return out
}

// limitedJSON is a field written as an object: its type word, and its limits.
type limitedJSON struct {
	Type     string `json:"type"`
	Optional bool   `json:"optional"`
	Min      *int64 `json:"min"`
	Max      *int64 `json:"max"`
}

// limited reads a field written as an object, {"type": "text", "max": 120}, and checks its limits.
func (r *reader) limited(at string, data json.RawMessage, limits bool) (TypeRef, bool) {
	var l limitedJSON
	if !r.strict(at, data, &l) {
		return TypeRef{}, false
	}
	if l.Type == "" {
		r.bad(at, `an object field names its "type" ({"type": "text", "max": 120})`)
		return TypeRef{}, false
	}
	ref := r.typeRef(at, l.Type)
	if l.Optional && ref.Optional {
		r.bad(at, `write optional once: %q with "optional": true, or %q`, strings.TrimSuffix(l.Type, "?"), l.Type)
		return ref, false
	}
	if l.Optional && ref.List {
		r.bad(at, `a list is never optional: an empty list is none; drop "optional"`)
		return ref, false
	}
	ref.Optional = ref.Optional || l.Optional
	ref.Min, ref.Max = l.Min, l.Max
	if ref.Min == nil && ref.Max == nil {
		return ref, true
	}
	switch {
	case !limits:
		r.bad(at, "limits apply to a command's input; write the type as a word (%s)", l.Type)
	case !ref.List && ref.Kind != Text && ref.Kind != Integer && ref.Kind != Number:
		r.bad(at, "min and max apply to text, integer, number and lists, not %s", l.Type)
	case ref.Kind == Text && !ref.List && ref.Min != nil && ref.Max == nil:
		r.bad(at, "text's min needs a max (its message names both: Must be between 3 and 80 characters)")
	case ref.Kind == Text && !ref.List && ref.Max != nil && *ref.Max < 1:
		r.bad(at, "max must be at least 1")
	case ref.Min != nil && ref.Max != nil && *ref.Min > *ref.Max:
		r.bad(at, "min must not be more than max")
	default:
		return ref, true
	}
	return ref, false
}

// typeRef reads a type word: a scalar or a type name, then [] for a list or ? for optional.
func (r *reader) typeRef(where, word string) TypeRef {
	var ref TypeRef
	w := word
	if s, ok := strings.CutSuffix(w, "[]"); ok {
		ref.List, w = true, s
	} else if s, ok := strings.CutSuffix(w, "?"); ok {
		ref.Optional, w = true, s
	}
	if slices.Contains(scalars, Kind(w)) {
		ref.Kind = Kind(w)
		if ref.Kind == Money && ref.List {
			r.bad(where, "a list of amounts of money is not supported: name a type holding each amount, or ask for it in roux")
		}
		return ref
	}
	ref.Kind = Named
	if pkg, name, ok := strings.Cut(w, "."); ok {
		if !slices.Contains(rouxTypes[pkg], name) {
			r.bad(where, "%q is not a type roux provides: the roux types a contract may name are activity.Entry and users.Member", w)
		}
		ref.Package, ref.Name = pkg, name
		return ref
	}
	if !pascal.MatchString(w) {
		r.bad(where, "%q is not a type: use text, email, phone, integer, number, boolean, id, date, time, moment, money, a choice, or a type name", word)
	}
	ref.Name = w
	return ref
}

// check looks at what one file says about itself: names it refers to, sorts, args, events.
func (r *reader) check(f *Feature) {
	named := map[string]bool{}
	for _, t := range f.Types {
		named[t.Name] = true
	}
	ref := func(where string, t TypeRef) {
		if t.Kind == Named && t.Package == "" && !named[t.Name] {
			r.bad(where, "there is no type named %s: add it under \"types\"", t.Name)
		}
	}
	for _, t := range f.Types {
		for _, fl := range t.Fields {
			ref("type "+t.Name+" field "+fl.Name, fl.Type)
		}
	}
	args := func(where string, fields []Field) {
		for _, fl := range fields {
			if !fl.Type.Scalar() {
				r.bad(where+" arg "+fl.Name, "args are single values (text, id, date, a choice...), not lists or objects: they arrive as query parameters")
			}
		}
	}
	events := func(where string, names []string) {
		for _, e := range names {
			if !camel.MatchString(e) {
				r.bad(where, "events are camelCase (itemsChanged), not %q", e)
			}
		}
	}
	for _, q := range f.Queries {
		where := "query " + q.Name
		args(where, q.Args)
		events(where, q.DependsOn)
		if row := r.typeRef(where+" row", q.Row); row.Kind != Named || row.List || row.Optional {
			r.bad(where+" row", "a row is one type's name (ItemRow, activity.Entry), not %q", q.Row)
		} else {
			ref(where+" row", row)
		}
		switch most := cmp.Or(q.MaxPageSize, page.DefaultMaxSize); {
		case q.PageSize < 0 || q.MaxPageSize < 0:
			r.bad(where, "pageSize and maxPageSize are counts of rows, not below 0")
		case q.PageSize > most:
			r.bad(where, "pageSize %d is above maxPageSize %d", q.PageSize, most)
		}
		// No sorts is a query in a fixed order (a history, newest first): it takes no sortBy.
		for _, s := range q.Sorts {
			if !upper.MatchString(s) {
				r.bad(where, "sorts are UPPER_CASE (DAY, TITLE), not %q", s)
			}
		}
		switch {
		case len(q.Sorts) == 0 && q.DefaultSort != "":
			r.bad(where, "defaultSort %q needs sorts, the sortBy words its paginator orders by; a query in a fixed order has neither", q.DefaultSort)
		case len(q.Sorts) > 0 && !slices.Contains(q.Sorts, q.DefaultSort):
			r.bad(where, "defaultSort %q is not one of its sorts %v", q.DefaultSort, q.Sorts)
		}
	}
	for _, l := range f.Lookups {
		where := "lookup " + l.Name
		args(where, l.Args)
		events(where, l.DependsOn)
		ref(where+" result", l.Result)
	}
	for _, c := range f.Commands {
		where := "command " + c.Name
		events(where, c.Emits)
		ref(where+" result", TypeRef{Kind: Named, Name: c.Result})
		for _, fl := range c.Input {
			if fl.Name == "validate" {
				r.bad(where+" input field validate", "\"validate\" is the name of the input's Validate method: rename the field")
			}
			if fl.Name == "amounts" || fl.Name == "useCurrency" {
				r.bad(where+" input field "+fl.Name, "%q is the name of a method of an input that takes money (cqrs.Priced): rename the field", fl.Name)
			}
			if fl.Type.Kind == Named {
				r.bad(where+" input field "+fl.Name, "an input field is a single value or a list of them (text, id[]), not an object")
			}
		}
	}
}

// activity reads a command's activity line against its input and result.
func (r *reader) activity(f *Feature, c *Command, a activityJSON) {
	where := "command " + c.Name + " activity"
	out := &Activity{Type: a.Type, Text: a.Text}
	if !dotted.MatchString(a.Type) {
		r.bad(where, "activity type %q must be lower case and dotted (item.added)", a.Type)
	}
	if strings.TrimSpace(a.Text) == "" {
		r.bad(where, "the text is the sentence the log shows (Added {input.title})")
	}
	field := func(p Path) (TypeRef, bool) {
		var fields []Field
		switch p.Source {
		case "input":
			fields = c.Input
		case "result":
			for _, t := range f.Types {
				if t.Name == c.Result {
					fields = t.Fields
				}
			}
		}
		for _, fl := range fields {
			if fl.Name == p.Field {
				return fl.Type, true
			}
		}
		return TypeRef{}, false
	}
	path := func(s string) (Path, bool) {
		src, name, ok := strings.Cut(s, ".")
		return Path{Source: src, Field: name}, ok && (src == "input" || src == "result")
	}
	for _, m := range hole.FindAllStringSubmatch(a.Text, -1) {
		p := Path{Source: m[1], Field: m[2]}
		t, ok := field(p)
		switch {
		case !ok:
			r.bad(where, "{%s} is not a field of the command's input or result", p)
		case p.Field == "type" || p.Field == "describe":
			r.bad(where, "{%s}: %q is the name of a method of the activity's kind (Type, Describe): rename the field", p, p.Field)
		case !t.Scalar():
			r.bad(where, "{%s} is not a single value: a placeholder names a text, number, id, date, time or choice", p)
		case t.Kind == Money:
			r.bad(where, "{%s} is an amount of money: a placeholder names a text, number, id, date, time or choice", p)
		case !slices.Contains(out.Placeholders, p):
			out.Placeholders = append(out.Placeholders, p)
		}
	}
	if p, ok := path(a.Anchor); !ok {
		r.bad(where, "the anchor is input.<field> or result.<field>, an id")
	} else if t, ok := field(p); !ok || t.Kind != ID || t.List || t.Optional {
		r.bad(where, "the anchor must be an id field of the input or result, not %s", a.Anchor)
	} else {
		out.Anchor = p
	}
	for _, rel := range a.Related {
		p, ok := path(rel)
		if t, found := field(p); !ok || !found || t.Kind != ID || t.Optional {
			r.bad(where, "related %s must be an id or id[] field of the input or result", rel)
			continue
		}
		out.Related = append(out.Related, p)
	}
	c.Activity = out
}

// across checks what the files say together: unique endpoint names, declared permissions.
func across(set Set) []string {
	var problems []string
	declared := map[string]bool{}
	for _, p := range app.RouxPermissions() {
		declared[p] = true
	}
	for _, f := range set.Features {
		for _, p := range f.Permissions {
			declared[p.Name] = true
		}
	}
	dirs := map[string]string{}
	for _, f := range set.Features {
		if other, ok := dirs[f.Dir]; ok {
			problems = append(problems, fmt.Sprintf("%s and %s are in one package: one contract per package (merge them, or move one to its own feature)", other, f.Path))
		}
		dirs[f.Dir] = f.Path
	}
	owner := map[string]string{}
	for _, f := range set.Features {
		name := func(n, permission string) {
			if other, ok := owner[n]; ok {
				problems = append(problems, fmt.Sprintf("%s: %q is also an endpoint of %s: endpoint names are unique in the app", f.Path, n, other))
			}
			owner[n] = f.Dir
			if permission != "" && !declared[permission] {
				problems = append(problems, fmt.Sprintf("%s: %s: permission %s is not declared: add it under \"permissions\" in its feature's contract", f.Path, n, strconv.Quote(permission)))
			}
		}
		for _, q := range f.Queries {
			name(q.Name, q.Permission)
		}
		for _, l := range f.Lookups {
			name(l.Name, l.Permission)
		}
		for _, c := range f.Commands {
			name(c.Name, c.Permission)
		}
	}
	return problems
}
