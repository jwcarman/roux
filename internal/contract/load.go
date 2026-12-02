package contract

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
)

// skipped are directories Load never looks in.
var skipped = []string{"node_modules", ".git", "frontend", "dist", "bin", "testdata"}

var (
	pascal = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*$`)
	camel  = regexp.MustCompile(`^[a-z][A-Za-z0-9]*$`)
	// linkKind is an emailed link's kind: a lower-case word (links.Issue's kind).
	linkKind   = regexp.MustCompile(`^[a-z][a-z0-9]*$`)
	upper      = regexp.MustCompile(`^[A-Z][A-Z0-9_]*$`)
	dotted     = regexp.MustCompile(`^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$`)
	permission = regexp.MustCompile(`^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$`)
	hole       = regexp.MustCompile(`\{([a-z]+)\.([A-Za-z0-9]+)\}`)
)

// otherModule is whether dir is the root of a module of its own: its contracts are its own
// generate's.
func otherModule(dir string) bool {
	_, err := os.Stat(filepath.Join(dir, "go.mod"))
	return err == nil
}

// Load finds every *.contract.json under root, reads each with the Go package beside it, and
// checks them together. The error lists every problem, each naming its file.
func Load(root string) (Set, error) {
	var paths []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != root && (slices.Contains(skipped, d.Name()) || otherModule(path)) {
			return filepath.SkipDir
		}
		if !d.IsDir() && strings.HasSuffix(d.Name(), ".contract.json") {
			paths = append(paths, path)
		}
		return nil
	})
	if err != nil {
		return Set{}, err
	}
	sort.Strings(paths)
	var set Set
	var problems []string
	for _, path := range paths {
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return Set{}, err
		}
		f, errs := read(path, rel)
		problems = append(problems, errs...)
		if len(errs) == 0 {
			set.Features = append(set.Features, f)
		}
	}
	problems = append(problems, across(set)...)
	if len(problems) > 0 {
		return Set{}, errors.New("contract: " + strings.Join(problems, "\n"))
	}
	return set, nil
}

// file is a contract as it is written; the objects whose order matters stay raw.
type file struct {
	Permissions json.RawMessage `json:"permissions"`
	Types       json.RawMessage `json:"types"`
	Queries     json.RawMessage `json:"queries"`
	Lookups     json.RawMessage `json:"lookups"`
	Commands    json.RawMessage `json:"commands"`
}

type queryJSON struct {
	Permission           string          `json:"permission"`
	Link                 string          `json:"link"`
	DependsOn            []string        `json:"dependsOn"`
	Args                 json.RawMessage `json:"args"`
	Row                  string          `json:"row"`
	Sorts                []string        `json:"sorts"`
	DefaultSort          string          `json:"defaultSort"`
	DefaultSortDirection string          `json:"defaultSortDirection"`
	Search               bool            `json:"search"`
	PageSize             int             `json:"pageSize"`
	MaxPageSize          int             `json:"maxPageSize"`
}

type lookupJSON struct {
	Permission string          `json:"permission"`
	Link       string          `json:"link"`
	DependsOn  []string        `json:"dependsOn"`
	Args       json.RawMessage `json:"args"`
	Result     string          `json:"result"`
}

type commandJSON struct {
	Permission string          `json:"permission"`
	Link       string          `json:"link"`
	Emits      []string        `json:"emits"`
	Input      json.RawMessage `json:"input"`
	Result     string          `json:"result"`
	Activity   *activityJSON   `json:"activity"`
}

type activityJSON struct {
	Type    string   `json:"type"`
	Text    string   `json:"text"`
	Anchor  string   `json:"anchor"`
	Related []string `json:"related"`
}

type choiceJSON struct {
	Choice   []string `json:"choice"`
	Optional bool     `json:"optional"`
}

// reader collects one file's problems, each prefixed with the file and where in it.
type reader struct {
	rel      string
	problems []string
}

func (r *reader) bad(where, format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	if where != "" {
		msg = where + ": " + msg
	}
	r.problems = append(r.problems, r.rel+": "+msg)
}

func read(path, rel string) (Feature, []string) {
	r := &reader{rel: rel}
	f := Feature{Path: rel, Dir: filepath.Dir(rel)}
	pkg, err := packageOf(filepath.Dir(path))
	if err != nil {
		r.bad("", "%v", err)
		return f, r.problems
	}
	f.Package = pkg
	data, err := os.ReadFile(path)
	if err != nil {
		r.bad("", "%v", err)
		return f, r.problems
	}
	var raw file
	if !r.strict("", data, &raw) {
		return f, r.problems
	}
	r.permissions(&f, raw.Permissions)
	r.types(&f, raw.Types)
	r.queries(&f, raw.Queries)
	r.lookups(&f, raw.Lookups)
	raws := r.commands(&f, raw.Commands)
	r.check(&f)
	for i := range f.Commands {
		if a, ok := raws[i]; ok {
			r.activity(&f, &f.Commands[i], a)
		}
	}
	return f, r.problems
}

func (r *reader) permissions(f *Feature, raw json.RawMessage) {
	for _, kv := range r.object("permissions", raw) {
		var meaning string
		if !r.strict("permission "+kv.key, kv.value, &meaning) {
			continue
		}
		if !permission.MatchString(kv.key) {
			r.bad("permission "+kv.key, "a permission is lower-case words joined by dots (items.read)")
		}
		f.Permissions = append(f.Permissions, Permission{Name: kv.key, Meaning: meaning})
	}
}

func (r *reader) types(f *Feature, raw json.RawMessage) {
	for _, kv := range r.object("types", raw) {
		if !pascal.MatchString(kv.key) {
			r.bad("type "+kv.key, "type names are PascalCase (ItemRow)")
		}
		f.Types = append(f.Types, Type{Name: kv.key, Fields: r.fields("type "+kv.key, kv.value, false)})
	}
}

func (r *reader) queries(f *Feature, raw json.RawMessage) {
	for _, kv := range r.object("queries", raw) {
		var q queryJSON
		if r.endpoint("query", kv, &q) {
			where := "query " + kv.key
			r.opener(where, q.Permission, q.Link)
			f.Queries = append(f.Queries, Query{Name: kv.key, Permission: q.Permission, Link: q.Link, DependsOn: q.DependsOn,
				Args: r.fields(where+" args", q.Args, false), Row: q.Row, Sorts: q.Sorts, DefaultSort: q.DefaultSort, DefaultSortDirection: q.DefaultSortDirection, Search: q.Search,
				PageSize: q.PageSize, MaxPageSize: q.MaxPageSize})
		}
	}
}

func (r *reader) lookups(f *Feature, raw json.RawMessage) {
	for _, kv := range r.object("lookups", raw) {
		var l lookupJSON
		if r.endpoint("lookup", kv, &l) {
			where := "lookup " + kv.key
			r.opener(where, l.Permission, l.Link)
			var result TypeRef
			if l.Result == "" {
				r.bad("", "%s has no result: name the type it answers", where)
			} else {
				result = r.typeRef(where+" result", l.Result)
			}
			f.Lookups = append(f.Lookups, Lookup{Name: kv.key, Permission: l.Permission, Link: l.Link, DependsOn: l.DependsOn,
				Args: r.fields(where+" args", l.Args, false), Result: result})
		}
	}
}

// commands reads the commands into f and returns each one's activity (by the command's index), which
// is checked once the whole feature has been read.
func (r *reader) commands(f *Feature, raw json.RawMessage) map[int]activityJSON {
	raws := map[int]activityJSON{}
	for _, kv := range r.object("commands", raw) {
		var c commandJSON
		if !r.endpoint("command", kv, &c) {
			continue
		}
		r.opener("command "+kv.key, c.Permission, c.Link)
		cmd := Command{Name: kv.key, Permission: c.Permission, Link: c.Link, Emits: c.Emits,
			Input: r.fields("command "+kv.key+" input", c.Input, true), Result: c.Result}
		if c.Activity != nil {
			raws[len(f.Commands)] = *c.Activity
		}
		f.Commands = append(f.Commands, cmd)
	}
	return raws
}
