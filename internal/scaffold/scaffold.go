package scaffold

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/jwcarman/roux/internal/contract"
)

// Request is what roux new surface was asked for: the page's route, what it shows (a query for a
// list, a lookup for one record; exactly one), and optionally the command it runs (a list's add, a
// record's edit).
type Request struct {
	Route, Query, Lookup, Command string
	// Existing reads a file of the app (a path relative to its module root) when it exists: a list
	// page's surface that does is kept, and the rest is written from it. Nil: nothing exists.
	Existing func(path string) ([]byte, bool)
}

// File is one file the page writes, its path relative to the app's module root.
type File struct {
	Path    string
	Content []byte
}

// Page is what a request writes, and what to do next, in order.
type Page struct {
	Files []File
	// Kept is the surface the page was written from, left as it was ("" when it was drawn).
	Kept string
	// AppJSON is app.json with the page's sidebar entry added; nil leaves app.json as it is.
	AppJSON []byte
	Next    []string
}

// New makes the page a request asks for from the app's contracts, or refuses it, naming the fix.
// It writes nothing.
func New(set contract.Set, req Request) (Page, error) {
	if (req.Query == "") == (req.Lookup == "") {
		return Page{}, errors.New("name what the page shows: --query for a list, --lookup for one record")
	}
	things, param, err := routeOf(req.Route)
	if err != nil {
		return Page{}, err
	}
	if req.Query != "" {
		return list(set, req, things, param)
	}
	return record(set, req, things, param)
}

var (
	listRoute   = regexp.MustCompile(`^/([a-z][A-Za-z0-9]*)$`)
	recordRoute = regexp.MustCompile(`^/([a-z][A-Za-z0-9]*)/\$([a-z][A-Za-z0-9]*)$`)
)

// routeOf is a route's first segment and its $param ("" for a list's).
func routeOf(route string) (things, param string, err error) {
	if m := listRoute.FindStringSubmatch(route); m != nil {
		return m[1], "", nil
	}
	if m := recordRoute.FindStringSubmatch(route); m != nil {
		return m[1], m[2], nil
	}
	return "", "", fmt.Errorf("%s is neither a list (/labels) nor a record (/labels/$labelId): a child list goes in a Card on its parent's page", route)
}

// found is a query, lookup or command and the feature whose contract declares it.
type found[T any] struct {
	feature contract.Feature
	item    T
}

func findQuery(set contract.Set, name string) (found[contract.Query], error) {
	var names []string
	for _, f := range set.Features {
		for _, q := range f.Queries {
			if q.Name == name {
				return found[contract.Query]{f, q}, nil
			}
			names = append(names, q.Name)
		}
	}
	if _, err := findLookup(set, name); err == nil {
		return found[contract.Query]{}, fmt.Errorf("%s is a lookup: a record's page is --lookup %s", name, name)
	}
	return found[contract.Query]{}, unknown("query", "queries", name, names)
}

func findLookup(set contract.Set, name string) (found[contract.Lookup], error) {
	var names []string
	for _, f := range set.Features {
		for _, l := range f.Lookups {
			if l.Name == name {
				return found[contract.Lookup]{f, l}, nil
			}
			names = append(names, l.Name)
		}
	}
	for _, f := range set.Features {
		for _, q := range f.Queries {
			if q.Name == name {
				return found[contract.Lookup]{}, fmt.Errorf("%s is a query: a list is --query %s", name, name)
			}
		}
	}
	return found[contract.Lookup]{}, unknown("lookup", "lookups", name, names)
}

func findCommand(set contract.Set, name string) (contract.Command, error) {
	var names []string
	for _, f := range set.Features {
		for _, c := range f.Commands {
			if c.Name == name {
				return c, nil
			}
			names = append(names, c.Name)
		}
	}
	return contract.Command{}, unknown("command", "commands", name, names)
}

func unknown(kind, kinds, name string, names []string) error {
	slices.Sort(names)
	return fmt.Errorf("no %s named %s: the %s are %s", kind, name, kinds, strings.Join(names, ", "))
}

// typeOf is the feature's type of that name; a type from another feature or from roux is empty
// (its fields are then left out).
func typeOf(f contract.Feature, name string) contract.Type {
	for _, t := range f.Types {
		if t.Name == name {
			return t
		}
	}
	return contract.Type{Name: name}
}

// frontendDir is the feature's folder in the front end: its contract's directory name.
func frontendDir(f contract.Feature) string {
	return "frontend/src/" + filepath.Base(f.Dir)
}

// pascalOf is a camel name with its first letter capitalised: "labels" is "Labels".
func pascalOf(camel string) string { return titleOf(camel) }

// constantOf is the name of the TypeScript constant permissions.gen.ts gives a permission.
func constantOf(permission string) string { return contract.PermissionConstant(permission) }

// kv is one member of a JSON object, written in the order given.
type kv struct {
	k string
	v any
}

// obj is a JSON object whose members keep their order, as a person reads a surface: id and component
// first.
type obj []kv

func (o obj) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, m := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, err := json.Marshal(m.k)
		if err != nil {
			return nil, err
		}
		v, err := json.Marshal(m.v)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// at is a binding to a path of the surface's data.
func at(path string) obj { return obj{{"@path", path}} }

// surfaceOf is a surface document, two-space indented (the app's prettier settles the rest).
func surfaceOf(id string, data obj, components []obj) []byte {
	out, err := json.MarshalIndent(obj{{"id", id}, {"data", data}, {"components", components}}, "", "  ")
	if err != nil {
		panic(err) // only strings, numbers, booleans and objects of them: never fails
	}
	return append(out, '\n')
}

// optionsOf is a Select's options for a choice: each word, labelled in words.
func optionsOf(words []string) []obj {
	options := make([]obj, len(words))
	for i, w := range words {
		options[i] = obj{{"value", w}, {"label", optionLabel(w)}}
	}
	return options
}

// optionLabel is the label a choice's word shows as: its words, the first capitalised.
func optionLabel(word string) string {
	return titleOf(strings.ReplaceAll(word, "_", " "))
}

// tsValue is a value as TypeScript source: JSON, which TypeScript reads as it is.
func tsValue(v any) string {
	out, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(out)
}

// tsObject is an object literal of the fields' values, in their order: { name: "", colour: "" }.
func tsObject(fields []contract.Field, value func(contract.Field) string) string {
	parts := make([]string, len(fields))
	for i, f := range fields {
		parts[i] = f.Name + ": " + value(f)
	}
	return "{ " + strings.Join(parts, ", ") + " }"
}
