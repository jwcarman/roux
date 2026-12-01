package contract

import (
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"

	"github.com/jwcarman/roux/app"
)

// rouxTS is the TypeScript of roux's types a contract may name, by their Go name: its name in
// contract.gen.ts, and its text.
var rouxTS = map[string]struct{ name, text string }{
	"users.Member": {"Member", "export interface Member {\n  id: string;\n  name: string;\n  active: boolean;\n}\n"},
	"activity.Entry": {"ActivityEntry", "export interface ActivityEntry {\n  id: string;\n  occurredAt: string;\n  type: string;\n" +
		"  description: string;\n  actorId: string | null;\n  actorName: string;\n  details: unknown;\n}\n"},
}

// tsReserved are the names contract.gen.ts declares for roux: an app's type may not take one.
var tsReserved = []string{"ActivityEntry", "Commands", "Member", "Money", "NoArgs", "Queries"}

// tsNamed is a named type's name in contract.gen.ts, adding a roux type's text to types.
func tsNamed(pkg, name string, types map[string]string) string {
	if pkg == "" {
		return name
	}
	r := rouxTS[pkg+"."+name]
	types[r.name] = r.text
	return r.name
}

// tsFile collects what the front end's contract file is made of, feature by feature.
type tsFile struct {
	types, owner                              map[string]string
	problems                                  []string
	queries, commands, qTable, cTable, schema []string
	rules                                     map[string]bool
	noArgs                                    bool
}

// add declares a type, refusing a name roux owns or another feature has.
func (t *tsFile) add(f Feature, name, text string) {
	if slices.Contains(tsReserved, name) {
		t.problems = append(t.problems, fmt.Sprintf("%s has a type named %s, one of roux's names in the front end's contract (%s): rename it", f.Path, name, strings.Join(tsReserved, ", ")))
		return
	}
	if prior, ok := t.owner[name]; ok && prior != f.Path {
		t.problems = append(t.problems, fmt.Sprintf("%s and %s both have a type named %s, and the front end's contract has one namespace: rename one", prior, f.Path, name))
		return
	}
	t.owner[name], t.types[name] = f.Path, text
}

// args is the name of an endpoint's args type, declared when it has any.
func (t *tsFile) args(f Feature, name string, fields []Field) string {
	if len(fields) == 0 {
		t.noArgs = true
		return "NoArgs"
	}
	n := exported(name) + "Args"
	t.add(f, n, tsInterface(n, fields, tsArgs, t.types))
	return n
}

func (t *tsFile) feature(f Feature) {
	for _, ty := range f.Types {
		t.add(f, ty.Name, tsInterface(ty.Name, ty.Fields, tsResult, t.types))
	}
	for _, q := range f.Queries {
		a := t.args(f, q.Name, withToken(q.Link, q.Args))
		pkg, name, ok := strings.Cut(q.Row, ".")
		if !ok {
			pkg, name = "", q.Row
		}
		row := tsNamed(pkg, name, t.types)
		t.queries = append(t.queries, fmt.Sprintf("  %s: { kind: \"query\"; args: %s; row: %s; dependsOn: %s };\n", q.Name, a, row, tsList(q.DependsOn)))
		t.qTable = append(t.qTable, fmt.Sprintf("    %s: { kind: \"query\", dependsOn: %s },\n", q.Name, tsList(q.DependsOn)))
	}
	for _, l := range f.Lookups {
		a := t.args(f, l.Name, withToken(l.Link, l.Args))
		t.queries = append(t.queries, fmt.Sprintf("  %s: { kind: \"lookup\"; args: %s; row: %s; dependsOn: %s };\n", l.Name, a, tsRef(l.Result, t.types), tsList(l.DependsOn)))
		t.qTable = append(t.qTable, fmt.Sprintf("    %s: { kind: \"lookup\", dependsOn: %s },\n", l.Name, tsList(l.DependsOn)))
	}
	for _, c := range f.Commands {
		t.command(f, c)
	}
}

func (t *tsFile) command(f Feature, c Command) {
	c.Input = withToken(c.Link, c.Input)
	in := exported(c.Name)
	t.add(f, in, tsInterface(in, c.Input, tsInput, t.types))
	emits := c.Emits
	if c.Activity != nil {
		emits = append(slices.Clone(emits), "activityRecorded")
	}
	t.commands = append(t.commands, fmt.Sprintf("  %s: { input: %s; result: %s; emits: %s };\n", c.Name, in, c.Result, tsList(emits)))
	t.cTable = append(t.cTable, fmt.Sprintf("    %s: { emits: %s, input: commandSchemas.%s },\n", c.Name, tsList(emits), c.Name))
	t.schema = append(t.schema, tsSchema(c, t.rules))
}

// TypeScriptFile is the app's frontend/src/contract.gen.ts: every contract's types, the Queries
// and Commands a surface's bindings are typed by, and the events the runtime refetches on. Names
// share one namespace in TypeScript, so two features with a type of one name are refused.
func TypeScriptFile(s Set) ([]byte, error) {
	t := &tsFile{types: map[string]string{}, owner: map[string]string{}, rules: map[string]bool{}}
	for _, f := range s.Features {
		t.feature(f)
	}
	if len(t.problems) > 0 {
		return nil, errors.New("contract: " + strings.Join(t.problems, "\n"))
	}
	if t.noArgs {
		t.types["NoArgs"] = "export type NoArgs = Record<string, never>;\n"
	}
	for _, rows := range [][]string{t.queries, t.commands, t.qTable, t.cTable, t.schema} {
		sort.Strings(rows)
	}
	return []byte(t.render()), nil
}

// render writes the file: imports, every type, the Queries and Commands tables, then the runtime's.
func (t *tsFile) render() string {
	names := make([]string, 0, len(t.types))
	for n := range t.types {
		names = append(names, n)
	}
	sort.Strings(names)

	var b strings.Builder
	b.WriteString("// Generated from the contract files by roux generate. Do not edit.\n\n")
	var imports []string
	if len(t.schema) > 0 {
		used := make([]string, 0, len(t.rules))
		for r := range t.rules {
			used = append(used, r)
		}
		sort.Strings(used)
		imports = append(imports, "import { z } from \"zod\";\n", "import { "+strings.Join(used, ", ")+" } from \"@jwcarman/roux-web/form\";\n")
	}
	if _, ok := t.types["Money"]; ok {
		imports = append(imports, "import type { Money } from \"@jwcarman/roux-web/money\";\n")
	}
	if len(imports) > 0 {
		b.WriteString(strings.Join(imports, "") + "\n")
	}
	for _, n := range names {
		if t.types[n] != "" {
			b.WriteString(t.types[n] + "\n")
		}
	}
	b.WriteString(tsTable("Queries", strings.Join(t.queries, "")))
	b.WriteString(tsTable("Commands", strings.Join(t.commands, "")))
	if len(t.schema) > 0 {
		b.WriteString("/** Each command's input rules, the contract's, in the server's words: a form validates with them. */\n")
		b.WriteString("export const commandSchemas = {\n" + strings.Join(t.schema, "") + "} as const;\n\n")
	}
	b.WriteString("/** Each query's events and each command's events and input rules, for the runtime (the types above are for the compiler). */\n")
	b.WriteString("export const contract = {\n  queries: {\n" + strings.Join(t.qTable, "") + "  },\n  commands: {\n" + strings.Join(t.cTable, "") + "  },\n} as const;\n")
	return b.String()
}

// tsSchema is a command's input as a Zod object of roux-web's rules, noting each rule it uses.
func tsSchema(c Command, rules map[string]bool) string {
	var b strings.Builder
	fmt.Fprintf(&b, "  %s: z.object({\n", c.Name)
	for _, fl := range c.Input {
		fmt.Fprintf(&b, "    %s: %s,\n", fl.Name, tsRule(fl.Type, rules))
	}
	b.WriteString("  }),\n")
	return b.String()
}

// tsRule is one field's rule: the kind's rule, its limits, then optional; a list wraps its item's rule.
func tsRule(t TypeRef, rules map[string]bool) string {
	call := func(name, args string) string {
		rules[name] = true
		return name + "(" + args + ")"
	}
	var r string
	switch t.Kind {
	case Text:
		r = call("text", "")
	case Email:
		r = call("email", "")
	case Phone:
		r = call("phone", "")
	case Integer:
		r = call("integer", "")
	case Number:
		r = call("number", "")
	case Boolean:
		r = call("boolean", "")
	case Date:
		r = call("date", "")
	case Time:
		r = call("time", "")
	case Moment:
		r = call("moment", "")
	case Money:
		r = call("money", "")
	case Choice:
		r = call("oneOf", "["+strings.ReplaceAll(tsChoice(t.Choice), " | ", ", ")+"]")
	default:
		r = call("id", "")
	}
	if t.List {
		r = call("list", r)
	}
	if t.Min != nil {
		r += fmt.Sprintf(".min(%d)", *t.Min)
	}
	if t.Max != nil {
		r += fmt.Sprintf(".max(%d)", *t.Max)
	}
	if t.Optional {
		r += ".optional()"
	}
	return r
}

// tsTable is the Queries or Commands interface; with no members it is Record<never, never>, since
// an empty interface accepts any value and the app's lint refuses it.
func tsTable(name, members string) string {
	if members == "" {
		return "export type " + name + " = Record<never, never>;\n\n"
	}
	return "export interface " + name + " {\n" + members + "}\n\n"
}

func tsList(names []string) string {
	q := make([]string, len(names))
	for i, n := range names {
		q[i] = fmt.Sprintf("%q", n)
	}
	return "[" + strings.Join(q, ", ") + "]"
}

// tsRef is a type's TypeScript, nullable when optional.
func tsRef(t TypeRef, types map[string]string) string {
	var base string
	switch t.Kind {
	case Integer, Number:
		base = "number"
	case Boolean:
		base = "boolean"
	case Choice:
		base = tsChoice(t.Choice)
	case Money:
		// roux-web's Money, imported rather than declared (an empty text marks the import).
		base, types["Money"] = "Money", ""
	case Named:
		base = tsNamed(t.Package, t.Name, types)
	default:
		base = "string"
	}
	switch {
	case t.List && t.Kind == Choice:
		return "(" + base + ")[]"
	case t.List:
		return base + "[]"
	case t.Optional:
		return base + " | null"
	}
	return base
}

// tsChoice is a choice's words as a union.
func tsChoice(words []string) string {
	return `"` + strings.Join(words, `" | "`) + `"`
}

// tsSide is which side of an endpoint an interface is.
type tsSide int

const (
	tsResult tsSide = iota // what the server answers
	tsArgs                 // a read's args, sent as query strings
	tsInput                // a command's input, sent as JSON
)

// tsInterface is a type, an endpoint's args or a command's input. Args arrive as query strings:
// each is text (or a choice's words), optional when the contract says so. An input's optional
// field may be left out or null; a list may be left out.
func tsInterface(name string, fields []Field, side tsSide, types map[string]string) string {
	if len(fields) == 0 {
		return "export type " + name + " = Record<string, never>;\n"
	}
	var b strings.Builder
	b.WriteString("export interface " + name + " {\n")
	for _, fl := range fields {
		typ, mark := tsRef(fl.Type, types), ""
		if side != tsResult && (fl.Type.Optional || fl.Type.List) {
			mark = "?"
		}
		if side == tsInput && fl.Type.Kind == Choice {
			// A form's value arrives as text; the server answers a word outside the choice with a
			// 400 under the field.
			typ = strings.Replace(typ, tsChoice(fl.Type.Choice), "string", 1)
			typ = strings.Replace(typ, "(string)[]", "string[]", 1)
		}
		if side == tsArgs {
			typ = "string"
			if fl.Type.Kind == Choice {
				typ = tsChoice(fl.Type.Choice)
			}
		}
		fmt.Fprintf(&b, "  %s%s: %s;\n", fl.Name, mark, typ)
	}
	b.WriteString("}\n")
	return b.String()
}

// withToken is a link endpoint's args or input as the browser sends them: the link's token first.
func withToken(link string, fields []Field) []Field {
	if link == "" {
		return fields
	}
	return append([]Field{{Name: "token", Type: TypeRef{Kind: Text}}}, fields...)
}

// PermissionConstant is a permission's constant: upper case, dots as underscores, roux's prefix dropped.
func PermissionConstant(permission string) string {
	return strings.ToUpper(strings.ReplaceAll(strings.TrimPrefix(permission, "roux."), ".", "_"))
}

// PermissionsFile is the app's frontend/src/permissions.gen.ts: roux's permissions, then each
// contract's, each a constant named after it (items.delete.any is ITEMS_DELETE_ANY; roux.admin is
// ADMIN), and PERMISSIONS, every one, for the navigation.
func PermissionsFile(s Set) []byte {
	permissions := app.RouxPermissions()
	for _, f := range s.Features {
		for _, p := range f.Permissions {
			permissions = append(permissions, p.Name)
		}
	}
	var b strings.Builder
	b.WriteString("// Generated from the contract files by roux generate. Do not edit.\n\n")
	names := make([]string, len(permissions))
	for i, p := range permissions {
		names[i] = PermissionConstant(p)
		fmt.Fprintf(&b, "export const %s = %q;\n", names[i], p)
	}
	b.WriteString("\n/** Every permission there is: what the navigation's items may need. */\n")
	list := strings.Join(names, ", ")
	if len("export const PERMISSIONS = [")+len(list)+len("] as const;") <= 80 {
		fmt.Fprintf(&b, "export const PERMISSIONS = [%s] as const;\n", list)
	} else {
		b.WriteString("export const PERMISSIONS = [\n")
		for _, n := range names {
			fmt.Fprintf(&b, "  %s,\n", n)
		}
		b.WriteString("] as const;\n")
	}
	b.WriteString("\nexport type Permission = (typeof PERMISSIONS)[number];\n")
	return []byte(b.String())
}
