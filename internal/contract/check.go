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
		if fl, ok := r.field(where+" field "+kv.key, kv, limits); ok {
			out = append(out, fl)
		}
	}
	return out
}

// field reads one field: a type word, a choice, or an object with limits.
func (r *reader) field(at string, kv member, limits bool) (Field, bool) {
	if !camel.MatchString(kv.key) {
		r.bad(at, "field names are camelCase (assigneeIds)")
	}
	var word string
	if err := json.Unmarshal(kv.value, &word); err == nil {
		return Field{Name: kv.key, Type: r.typeRef(at, word)}, true
	}
	if bytes.Contains(kv.value, []byte(`"choice"`)) {
		var c choiceJSON
		if !r.strict(at, kv.value, &c) {
			return Field{}, false
		}
		if len(c.Choice) == 0 {
			r.bad(at, "a choice needs at least one word")
		}
		return Field{Name: kv.key, Type: TypeRef{Kind: Choice, Choice: c.Choice, Optional: c.Optional}}, true
	}
	if bytes.Contains(kv.value, []byte(`"type"`)) || bytes.Contains(kv.value, []byte(`"min"`)) || bytes.Contains(kv.value, []byte(`"max"`)) {
		ref, ok := r.limited(at, kv.value, limits)
		return Field{Name: kv.key, Type: ref}, ok
	}
	r.bad(at, "a field's type is a word (text, id, date?, ItemRow[]), a choice, or {\"type\": ..., \"max\": ...}; name the object in \"types\" and use its name")
	return Field{}, false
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
	if w == "delivery" {
		if ref.List {
			r.bad(where, "a delivery is one record's state (roux_delivery.state): name a type holding each record's delivery")
		}
		ref.Kind, ref.Choice = Choice, slices.Clone(DeliveryStates)
		return ref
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
		r.bad(where, "%q is not a type: use text, email, phone, integer, number, boolean, id, date, time, moment, money, delivery, a choice, or a type name", word)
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
	for _, t := range f.Types {
		for _, fl := range t.Fields {
			r.checkNamed(named, "type "+t.Name+" field "+fl.Name, fl.Type)
		}
	}
	for _, q := range f.Queries {
		r.checkQuery(named, q)
	}
	for _, l := range f.Lookups {
		where := "lookup " + l.Name
		r.checkArgs(where, l.Args)
		r.checkEvents(where, l.DependsOn)
		r.checkNamed(named, where+" result", l.Result)
	}
	for _, c := range f.Commands {
		r.checkCommand(named, c)
	}
}

// checkNamed reports a type name the file does not declare under "types".
func (r *reader) checkNamed(named map[string]bool, where string, t TypeRef) {
	if t.Kind == Named && t.Package == "" && !named[t.Name] {
		r.bad(where, "there is no type named %s: add it under \"types\"", t.Name)
	}
}

func (r *reader) checkArgs(where string, fields []Field) {
	for _, fl := range fields {
		if !fl.Type.Scalar() {
			r.bad(where+" arg "+fl.Name, "args are single values (text, id, date, a choice...), not lists or objects: they arrive as query parameters")
		}
	}
}

func (r *reader) checkEvents(where string, names []string) {
	for _, e := range names {
		if !camel.MatchString(e) {
			r.bad(where, "events are camelCase (itemsChanged), not %q", e)
		}
	}
}

func (r *reader) checkQuery(named map[string]bool, q Query) {
	where := "query " + q.Name
	r.checkArgs(where, q.Args)
	r.checkEvents(where, q.DependsOn)
	if row := r.typeRef(where+" row", q.Row); row.Kind != Named || row.List || row.Optional {
		r.bad(where+" row", "a row is one type's name (ItemRow, activity.Entry), not %q", q.Row)
	} else {
		r.checkNamed(named, where+" row", row)
	}
	switch most := cmp.Or(q.MaxPageSize, page.DefaultMaxSize); {
	case q.PageSize < 0 || q.MaxPageSize < 0:
		r.bad(where, "pageSize and maxPageSize are counts of rows, not below 0")
	case q.PageSize > most:
		r.bad(where, "pageSize %d is above maxPageSize %d", q.PageSize, most)
	}
	r.checkSorts(where, q)
}

func (r *reader) checkSorts(where string, q Query) {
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
	switch {
	case q.DefaultSortDirection != "" && q.DefaultSortDirection != "ASC" && q.DefaultSortDirection != "DESC":
		r.bad(where, "defaultSortDirection %q is ASC or DESC: the direction a page is in when none is asked for (DESC for newest first)", q.DefaultSortDirection)
	case len(q.Sorts) == 0 && q.DefaultSortDirection != "":
		r.bad(where, "defaultSortDirection %q needs sorts and a defaultSort; a query in a fixed order has none", q.DefaultSortDirection)
	}
}

func (r *reader) checkCommand(named map[string]bool, c Command) {
	where := "command " + c.Name
	r.checkEvents(where, c.Emits)
	if c.Result == "" {
		r.bad("", "%s has no result: name the type it answers, as \"result\": \"ThingChanged\" with a \"ThingChanged\": {\"id\": \"id\"} under \"types\"", where)
	} else {
		r.checkNamed(named, where+" result", TypeRef{Kind: Named, Name: c.Result})
	}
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

// activityField is the type of the field p names in c's input or result.
func activityField(f *Feature, c *Command, p Path) (TypeRef, bool) {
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

// activityPath reads "input.field" or "result.field".
func activityPath(s string) (Path, bool) {
	src, name, ok := strings.Cut(s, ".")
	return Path{Source: src, Field: name}, ok && (src == "input" || src == "result")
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
	for _, m := range hole.FindAllStringSubmatch(a.Text, -1) {
		p := Path{Source: m[1], Field: m[2]}
		if r.placeholderOK(where, p, f, c) && !slices.Contains(out.Placeholders, p) {
			out.Placeholders = append(out.Placeholders, p)
		}
	}
	if p, ok := activityPath(a.Anchor); !ok {
		r.bad(where, "the anchor is input.<field> or result.<field>, an id")
	} else if t, ok := activityField(f, c, p); !ok || t.Kind != ID || t.List || t.Optional {
		r.bad(where, "the anchor must be an id field of the input or result, not %s", a.Anchor)
	} else {
		out.Anchor = p
	}
	for _, rel := range a.Related {
		p, ok := activityPath(rel)
		if t, found := activityField(f, c, p); !ok || !found || t.Kind != ID || t.Optional {
			r.bad(where, "related %s must be an id or id[] field of the input or result", rel)
			continue
		}
		out.Related = append(out.Related, p)
	}
	c.Activity = out
}

// placeholderOK reports whether the placeholder p of an activity's text names a single value,
// and says what is wrong when it does not.
func (r *reader) placeholderOK(where string, p Path, f *Feature, c *Command) bool {
	t, ok := activityField(f, c, p)
	switch {
	case !ok:
		r.bad(where, "{%s} is not a field of the command's input or result", p)
	case p.Field == "type" || p.Field == "describe":
		r.bad(where, "{%s}: %q is the name of a method of the activity's kind (Type, Describe): rename the field", p, p.Field)
	case !t.Scalar():
		r.bad(where, "{%s} is not a single value: a placeholder names a text, number, id, date, time or choice", p)
	case t.Kind == Money:
		r.bad(where, "{%s} is an amount of money: a placeholder names a text, number, id, date, time or choice", p)
	default:
		return true
	}
	return false
}

// across checks what the files say together: unique endpoint names, declared permissions.
func across(set Set) []Problem {
	declared := map[string]bool{}
	for _, p := range app.RouxPermissions() {
		declared[p] = true
	}
	for _, f := range set.Features {
		for _, p := range f.Permissions {
			declared[p.Name] = true
		}
	}
	e := &endpointNames{declared: declared, owner: map[string]string{}, problems: onePerPackage(set)}
	for _, f := range set.Features {
		for _, q := range f.Queries {
			e.add(f, q.Name, q.Permission)
		}
		for _, l := range f.Lookups {
			e.add(f, l.Name, l.Permission)
		}
		for _, c := range f.Commands {
			e.add(f, c.Name, c.Permission)
		}
	}
	return e.problems
}

// endpointNames collects the endpoint names of every feature, and what is wrong with them.
type endpointNames struct {
	declared map[string]bool
	owner    map[string]string
	problems []Problem
}

func (e *endpointNames) add(f Feature, name, permission string) {
	if other, ok := e.owner[name]; ok {
		e.problems = append(e.problems, Problem{File: f.Path, Message: fmt.Sprintf("%q is also an endpoint of %s: endpoint names are unique in the app", name, other)})
	}
	e.owner[name] = f.Dir
	if permission != "" && !e.declared[permission] {
		e.problems = append(e.problems, Problem{File: f.Path, Message: fmt.Sprintf("%s: permission %s is not declared: add it under \"permissions\" in its feature's contract", name, strconv.Quote(permission))})
	}
}

// onePerPackage reports the contracts that share a package.
func onePerPackage(set Set) []Problem {
	var problems []Problem
	dirs := map[string]string{}
	for _, f := range set.Features {
		if other, ok := dirs[f.Dir]; ok {
			problems = append(problems, Problem{File: f.Path, Message: fmt.Sprintf("is in one package with %s: one contract per package (merge them, or move one to its own feature)", other)})
		}
		dirs[f.Dir] = f.Path
	}
	return problems
}
