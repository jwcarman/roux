package contract

import (
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// GoFile is the feature's contract.gen.go: its permission and event constants, its types, each
// endpoint's args and input in the shape JSON and query strings arrive in and in the shape the
// handlers take, the Handlers interface, and Endpoints, which serves them with the contract's
// names, permissions and events.
// The generated Go's repeated lines: a constant's declaration, and the start of a validation.
const (
	constantLine      = "%s = %q"
	declareViolations = "var bad []problem.Violation"
)

func GoFile(f Feature) ([]byte, error) {
	g := &goGen{f: f}
	g.file()
	out, err := format.Source([]byte(g.String()))
	if err != nil {
		return nil, fmt.Errorf("contract: the Go generated for %s does not parse (a roux bug): %w\n%s", f.Path, err, g.String())
	}
	if twice := declaredTwice(out); len(twice) > 0 {
		return nil, fmt.Errorf("contract: %s: the generated Go would declare %s twice: rename one of the contract's names that make it (a type, an endpoint, an event, an activity type, a choice word)",
			f.Path, strings.Join(twice, ", "))
	}
	return out, nil
}

// declaredTwice is each top-level name the file declares more than once, in order.
func declaredTwice(src []byte) []string {
	file, err := parser.ParseFile(token.NewFileSet(), "", src, parser.SkipObjectResolution)
	if err != nil {
		return nil
	}
	seen := map[string]bool{}
	var twice []string
	for _, id := range topLevelNames(file) {
		if id.Name == "_" || id.Name == "init" {
			continue
		}
		if seen[id.Name] && !slices.Contains(twice, id.Name) {
			twice = append(twice, id.Name)
		}
		seen[id.Name] = true
	}
	return twice
}

// topLevelNames are the names the file declares at its top level, in order: functions (methods
// aside), types, variables and constants.
func topLevelNames(file *ast.File) []*ast.Ident {
	var names []*ast.Ident
	for _, d := range file.Decls {
		switch d := d.(type) {
		case *ast.FuncDecl:
			if d.Recv == nil {
				names = append(names, d.Name)
			}
		case *ast.GenDecl:
			names = append(names, specNames(d.Specs)...)
		}
	}
	return names
}

func specNames(specs []ast.Spec) []*ast.Ident {
	var names []*ast.Ident
	for _, spec := range specs {
		switch s := spec.(type) {
		case *ast.TypeSpec:
			names = append(names, s.Name)
		case *ast.ValueSpec:
			names = append(names, s.Names...)
		}
	}
	return names
}

// The lines of generated Go that open or continue a block, and the parameters most endpoints take,
// which the generators write in many places.
const (
	openConst    = "const ("
	openStruct   = "type %s struct {"
	elseBranch   = "} else {"
	endpointOpen = "cqrs.%s[%s, %s]{"
	callerParam  = "caller *authn.Principal"
	linkParam    = "link links.Link"
	readParams   = "ctx context.Context, db page.Querier, "
)

type goGen struct {
	strings.Builder
	f Feature
}

// p writes one line; a strings.Builder never fails to write.
func (g *goGen) p(format string, args ...any) {
	_, _ = fmt.Fprintf(g, format+"\n", args...)
}

// exported is a JSON or contract name as a Go identifier: madeOn is MadeOn, ownerIds OwnerIDs,
// items.delete.any ItemsDeleteAny, thing.added ThingAdded, "In progress" InProgress.
// column is a field's database column: camelCase as snake_case (createdByName is created_by_name).
func column(name string) string {
	var b strings.Builder
	for i, r := range name {
		if unicode.IsUpper(r) {
			if i > 0 {
				b.WriteByte('_')
			}
			r = unicode.ToLower(r)
		}
		b.WriteRune(r)
	}
	return b.String()
}

func exported(name string) string {
	var b strings.Builder
	up := true
	for _, r := range name {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			up = true
			continue
		}
		if up {
			r = unicode.ToUpper(r)
		}
		up = false
		b.WriteRune(r)
	}
	s := b.String()
	switch {
	case s == "Id":
		return "ID"
	case strings.HasSuffix(s, "Ids"):
		return strings.TrimSuffix(s, "Ids") + "IDs"
	case strings.HasSuffix(s, "Id"):
		return strings.TrimSuffix(s, "Id") + "ID"
	}
	return s
}

func unexported(name string) string {
	s := exported(name)
	return strings.ToLower(s[:1]) + s[1:]
}

func quoted(words []string) string {
	q := make([]string, len(words))
	for i, w := range words {
		q[i] = fmt.Sprintf("%q", w)
	}
	return strings.Join(q, ", ")
}

// where is what a value is part of, for the names of its generated types.
type where int

const (
	inResult where = iota // a type's field: results and rows
	inClean               // an arg or an input field, as the handler takes it
)

// goType is a field's Go type. owner names the struct, for a choice's type.
func goType(t TypeRef, owner, field string, w where) string {
	var base string
	switch t.Kind {
	case Text, Email, Phone, Time:
		base = "string"
	case Integer:
		base = "int64"
	case Number:
		base = "float64"
	case Boolean:
		base = "bool"
	case ID:
		base = "uuid.UUID"
	case Date:
		base = "string"
		if w == inClean {
			base = "time.Time"
		}
	case Moment:
		base = "time.Time"
	case Money:
		base = "money.Money"
	case Choice:
		base = owner + exported(field)
	case Named:
		base = t.Name
		if t.Package != "" {
			base = t.Package + "." + t.Name
		}
	}
	switch {
	case t.List:
		return "[]" + base
	case t.Optional:
		return "*" + base
	}
	return base
}

func (g *goGen) file() {
	f := g.f
	var body goGen
	body.f = f
	body.constants()
	for _, t := range f.Types {
		body.typ(t)
	}
	for _, q := range f.Queries {
		body.query(q)
	}
	for _, l := range f.Lookups {
		body.lookup(l)
	}
	for _, c := range f.Commands {
		body.command(c)
	}
	body.handlers()
	body.endpoints()
	text := body.String()

	g.p("// Code generated by roux generate from %s; DO NOT EDIT.", strings.TrimPrefix(f.Path, f.Dir+"/"))
	g.p("")
	g.p("package %s", f.Package)
	g.p("")
	g.p("import (")
	for _, imp := range []struct{ use, path string }{
		{"context.", "context"}, {"json.", "encoding/json"}, {"regexp.", "regexp"}, {"slices.", "slices"}, {"strconv.", "strconv"},
		{"strings.", "strings"}, {"time.", "time"},
	} {
		if strings.Contains(text, imp.use) {
			g.p("%q", imp.path)
		}
	}
	g.p("")
	for _, imp := range []struct{ use, path string }{
		{"uuid.", "github.com/google/uuid"}, {"pgx.", "github.com/jackc/pgx/v5"},
	} {
		if strings.Contains(text, imp.use) {
			g.p("%q", imp.path)
		}
	}
	g.p("")
	for _, imp := range []struct{ use, path string }{
		{"activity.", "github.com/jwcarman/roux/activity"}, {"authn.", "github.com/jwcarman/roux/authn"},
		{"cqrs.", "github.com/jwcarman/roux/cqrs"}, {"links.", "github.com/jwcarman/roux/links"}, {"money.", "github.com/jwcarman/roux/money"}, {"page.", "github.com/jwcarman/roux/page"},
		{"problem.", "github.com/jwcarman/roux/problem"}, {"users.", "github.com/jwcarman/roux/users"},
	} {
		if strings.Contains(text, imp.use) {
			g.p("%q", imp.path)
		}
	}
	g.p(")")
	g.p("")
	g.WriteString(text)
}

// events is every event the feature names, sorted.
func (g *goGen) events() []string {
	var out []string
	add := func(names []string) {
		for _, n := range names {
			if !slices.Contains(out, n) {
				out = append(out, n)
			}
		}
	}
	for _, q := range g.f.Queries {
		add(q.DependsOn)
	}
	for _, l := range g.f.Lookups {
		add(l.DependsOn)
	}
	for _, c := range g.f.Commands {
		add(c.Emits)
	}
	slices.Sort(out)
	return out
}

func (g *goGen) constants() {
	if len(g.f.Permissions) > 0 {
		g.p("// The feature's permissions.")
		g.p(openConst)
		for _, p := range g.f.Permissions {
			g.p("%s = %q // %s", exported(p.Name), p.Name, p.Meaning)
		}
		g.p(")")
		g.p("")
		g.p("// Permissions is every permission the feature declares.")
		names := make([]string, len(g.f.Permissions))
		for i, p := range g.f.Permissions {
			names[i] = exported(p.Name)
		}
		g.p("var Permissions = []string{%s}", strings.Join(names, ", "))
		g.p("")
	}
	if ev := g.events(); len(ev) > 0 {
		g.p("// The events the feature's endpoints emit or depend on.")
		g.p(openConst)
		for _, e := range ev {
			g.p(constantLine, exported(e), e)
		}
		g.p(")")
		g.p("")
	}
	g.choiceConstants()
}

// choiceSets is every list of words a choice offers, in order, each once: the feature's args and
// inputs, and with types its types' fields too.
func (g *goGen) choiceSets(types bool) [][]string {
	var sets [][]string
	add := func(fields []Field) {
		for _, fl := range fields {
			if fl.Type.Kind == Choice && !slices.ContainsFunc(sets, func(s []string) bool { return slices.Equal(s, fl.Type.Choice) }) {
				sets = append(sets, fl.Type.Choice)
			}
		}
	}
	if types {
		for _, t := range g.f.Types {
			add(t.Fields)
		}
	}
	for _, q := range g.f.Queries {
		add(q.Args)
	}
	for _, l := range g.f.Lookups {
		add(l.Args)
	}
	for _, c := range g.f.Commands {
		add(c.Input)
	}
	return sets
}

// wordLike is a word that is a single run of letters, digits and underscores.
var wordLike = regexp.MustCompile(`^\w+$`)

// choiceWord is how generated code writes a choice's word: a name for one with a space or a mark in
// it, since several choices may offer it and the same literal written again and again is a smell.
func choiceWord(word string) string {
	if wordLike.MatchString(word) {
		return fmt.Sprintf("%q", word)
	}
	return "word" + exported(word)
}

// choiceMessageName is the name of the constant that holds a choice's "Must be one of" message.
func choiceMessageName(words []string) string {
	return "mustBeOneOf" + exported(strings.Join(words, " "))
}

// choiceConstants writes the words and messages that more than one place in the file would repeat.
func (g *goGen) choiceConstants() {
	var words []string
	for _, set := range g.choiceSets(true) {
		for _, w := range set {
			if !wordLike.MatchString(w) && !slices.Contains(words, w) {
				words = append(words, w)
			}
		}
	}
	if len(words) > 0 {
		g.p("// Choice words that are more than a single word, named once.")
		g.p(openConst)
		for _, w := range words {
			g.p(constantLine, choiceWord(w), w)
		}
		g.p(")")
		g.p("")
	}
	if sets := g.choiceSets(false); len(sets) > 0 {
		g.p("// What a violation says about a choice, in the browser's words.")
		g.p(openConst)
		for _, set := range sets {
			g.p(constantLine, choiceMessageName(set), "Must be one of "+strings.Join(set, ", "))
		}
		g.p(")")
		g.p("")
	}
}

// choices writes the choice types of a struct's fields.
func (g *goGen) choices(owner string, fields []Field) {
	for _, fl := range fields {
		if fl.Type.Kind != Choice {
			continue
		}
		name := owner + exported(fl.Name)
		g.p("// %s is %s's %s: one of %s.", name, owner, fl.Name, strings.Join(fl.Type.Choice, ", "))
		g.p("type %s string", name)
		g.p("")
		g.p(openConst)
		for _, word := range fl.Type.Choice {
			g.p("%s%s %s = %s", name, exported(word), name, choiceWord(word))
		}
		g.p(")")
		g.p("")
	}
}

func (g *goGen) typ(t Type) {
	g.choices(t.Name, t.Fields)
	g.p("// %s is a type of the contract. Each field's db tag is its column, snake_case, for a", t.Name)
	g.p("// paginator or a scan of a view with those columns.")
	g.p(openStruct, t.Name)
	for _, fl := range t.Fields {
		g.p("%s %s `json:%q db:%q`", exported(fl.Name), goType(fl.Type, t.Name, fl.Name, inResult), fl.Name, column(fl.Name))
	}
	g.p("}")
	g.p("")
	var lists []Field
	for _, fl := range t.Fields {
		if fl.Type.List {
			lists = append(lists, fl)
		}
	}
	if len(lists) > 0 {
		g.p("// MarshalJSON writes an empty list where a list is nil: a list is never null.")
		g.p("func (v %s) MarshalJSON() ([]byte, error) {", t.Name)
		g.p("type plain %s", t.Name)
		for _, fl := range lists {
			g.p("if v.%s == nil { v.%s = %s{} }", exported(fl.Name), exported(fl.Name), goType(fl.Type, t.Name, fl.Name, inResult))
		}
		g.p("return json.Marshal(plain(v))")
		g.p("}")
		g.p("")
	}
}

// argsTypes writes a read's typed args, the strings they arrive as, and the parse between them.
func (g *goGen) argsTypes(endpoint string, args []Field) {
	if len(args) == 0 {
		return
	}
	name := exported(endpoint) + "Args"
	wire := unexported(endpoint) + "ArgsWire"
	g.choices(name, args)
	g.p("// %s are the %s endpoint's args.", name, endpoint)
	g.p(openStruct, name)
	for _, fl := range args {
		g.p("%s %s", exported(fl.Name), goType(fl.Type, name, fl.Name, inClean))
	}
	g.p("}")
	g.p("")
	g.p(openStruct, wire)
	for _, fl := range args {
		tag := fmt.Sprintf(`query:"%s"`, fl.Name)
		if fl.Type.Kind == Choice {
			tag += fmt.Sprintf(` oneof:"%s"`, strings.Join(fl.Type.Choice, ","))
		}
		g.p("%s string `%s`", exported(fl.Name), tag)
	}
	g.p("}")
	g.p("")
	g.p("func (w %s) parse() (%s, error) {", wire, name)
	g.p("var a %s", name)
	g.p(declareViolations)
	for _, fl := range args {
		g.p("bad = append(bad, w.parse%s(&a)...)", exported(fl.Name))
	}
	g.p("if len(bad) > 0 { return a, problem.Validation(bad...) }")
	g.p("return a, nil")
	g.p("}")
	g.p("")
	// One method per arg keeps each generated function small however many args the contract has.
	for _, fl := range args {
		g.p("// parse%s reads the %s arg into a; it answers what is wrong with it.", exported(fl.Name), fl.Name)
		g.p("func (w %s) parse%s(a *%s) []problem.Violation {", wire, exported(fl.Name), name)
		g.p(declareViolations)
		g.scalar("w."+exported(fl.Name), "a."+exported(fl.Name), fl, name)
		g.p("return bad")
		g.p("}")
		g.p("")
	}
}

var hhmm = "^([01][0-9]|2[0-3]):[0-5][0-9]$"

// scalar writes the conversion of one string (src) into dst, collecting violations in bad.
// src is a string expression; an empty one is absent.
func (g *goGen) scalar(src, dst string, fl Field, owner string) {
	t := fl.Type
	if t.Optional {
		g.p("if s := strings.TrimSpace(%s); s != \"\" {", src)
	} else {
		g.p("if s := strings.TrimSpace(%s); s == \"\" {", src)
		g.p("bad = append(bad, problem.Violation{Field: %q, Message: %s})", fl.Name, missing(t))
		g.p(elseBranch)
	}
	set := func(expr string) {
		switch {
		case t.Optional && expr == "v":
			g.p("%s = &v", dst)
		case t.Optional:
			g.p("v := %s", expr)
			g.p("%s = &v", dst)
		default:
			g.p("%s = %s", dst, expr)
		}
	}
	invalid := fmt.Sprintf("bad = append(bad, problem.Violation{Field: %q, Message: problem.InvalidValue})", fl.Name)
	// A date or time a person types reads as the browser's rule says (contracts/shapes.json).
	badFormat := fmt.Sprintf("bad = append(bad, problem.Violation{Field: %q, Message: problem.BadFormat})", fl.Name)
	parsed := func(call string) {
		g.p("if v, err := %s; err != nil { %s } else {", call, invalid)
		set("v")
		g.p("}")
	}
	switch t.Kind {
	case Text:
		set("s")
	case Email, Phone:
		g.p("if m := problem.%s(s); m != \"\" { bad = append(bad, problem.Violation{Field: %q, Message: m}) } else {", exported(string(t.Kind)), fl.Name)
		set("s")
		g.p("}")
	case Integer:
		parsed("strconv.ParseInt(s, 10, 64)")
	case Number:
		parsed("strconv.ParseFloat(s, 64)")
	case Boolean:
		parsed("strconv.ParseBool(s)")
	case ID:
		parsed("uuid.Parse(s)")
	case Date:
		g.p("if v, err := time.Parse(time.DateOnly, s); err != nil { %s } else {", badFormat)
		set("v")
		g.p("}")
	case Moment:
		parsed("time.Parse(time.RFC3339Nano, s)")
	case Time:
		g.p("if !contractTimeOfDay.MatchString(s) { %s } else {", badFormat)
		set("s")
		g.p("}")
	case Choice:
		name := owner + exported(fl.Name)
		g.p("if v := %s(s); !slices.Contains([]%s{%s}, v) {", name, name, choiceList(name, t.Choice))
		g.p("bad = append(bad, problem.Violation{Field: %q, Message: %s})", fl.Name, choiceMessageName(t.Choice))
		g.p(elseBranch)
		set("v")
		g.p("}")
	}
	g.p("}")
}

func choiceList(name string, words []string) string {
	out := make([]string, len(words))
	for i, w := range words {
		out[i] = name + exported(w)
	}
	return strings.Join(out, ", ")
}

func (g *goGen) query(q Query) {
	g.argsTypes(q.Name, q.Args)
	if len(q.Sorts) == 0 {
		return
	}
	sort := exported(q.Name) + "Sort"
	g.p("// %s is how the %s query may be sorted: the sortBy words a client sends.", sort, q.Name)
	g.p("type %s string", sort)
	g.p("")
	g.p(openConst)
	for _, s := range q.Sorts {
		g.p("%s%s %s = %q", sort, exported(strings.ToLower(s)), sort, s)
	}
	g.p(")")
	g.p("")
}

func (g *goGen) lookup(l Lookup) { g.argsTypes(l.Name, l.Args) }

func (g *goGen) command(c Command) {
	name := exported(c.Name)
	wire := unexported(c.Name) + "Wire"
	g.choices(name, c.Input)
	g.p("// %s is the %s command's input, its shape checked. Its Validate, written beside the", name, c.Name)
	g.p("// handlers, checks the rest (a length, a range) and answers the clean input Run is given.")
	g.p(openStruct, name)
	for _, fl := range c.Input {
		g.p("%s %s", exported(fl.Name), goType(fl.Type, name, fl.Name, inClean))
	}
	g.p("}")
	g.p("")
	g.p("// %s is the %s command's input as JSON brings it.", wire, c.Name)
	g.p(openStruct, wire)
	for _, fl := range c.Input {
		w := "*string"
		switch {
		case fl.Type.List && (fl.Type.Kind == Integer):
			w = "[]int64"
		case fl.Type.List && (fl.Type.Kind == Number):
			w = "[]float64"
		case fl.Type.List && (fl.Type.Kind == Boolean):
			w = "[]bool"
		case fl.Type.List:
			w = "[]string"
		case fl.Type.Kind == Money:
			w = "json.RawMessage"
		case fl.Type.Kind == Integer:
			w = "*int64"
		case fl.Type.Kind == Number:
			w = "*float64"
		case fl.Type.Kind == Boolean:
			w = "*bool"
		}
		g.p("%s %s `json:%q`", exported(fl.Name), w, fl.Name)
	}
	g.p("clean %s", name)
	amounts := amountsOf(c)
	if len(amounts) > 0 {
		g.p("currency money.Currency")
	}
	g.p("}")
	g.p("")
	g.p("// Validate checks the input's shape, every field at once, then %s's own rules.", name)
	g.p("func (w %s) Validate() (%s, error) {", wire, wire)
	g.p("var in %s", name)
	g.p(declareViolations)
	for _, fl := range c.Input {
		g.p("bad = append(bad, w.check%s(&in)...)", exported(fl.Name))
	}
	g.p("if len(bad) > 0 { return w, problem.Validation(bad...) }")
	g.p("clean, err := in.Validate()")
	g.p("if err != nil { return w, err }")
	g.p("w.clean = clean")
	g.p("return w, nil")
	g.p("}")
	g.p("")
	// One method per input field keeps each generated function small however many fields it has.
	for _, fl := range c.Input {
		g.p("// check%s converts the %s field into in; it answers what is wrong with it.", exported(fl.Name), fl.Name)
		g.p("func (w %s) check%s(in *%s) []problem.Violation {", wire, exported(fl.Name), name)
		g.p(declareViolations)
		g.inputField(fl, name)
		g.p("return bad")
		g.p("}")
		g.p("")
	}
	if len(amounts) > 0 {
		g.p("// Amounts names %s's inputs that are amounts of money (cqrs.Priced).", c.Name)
		g.p("func (*%s) Amounts() []string { return []string{%s} }", wire, quoted(amounts))
		g.p("")
		g.p("// UseCurrency is the organization's currency, which every amount must be in (cqrs.Priced).")
		g.p("func (w *%s) UseCurrency(c money.Currency) { w.currency = c }", wire)
		g.p("")
	}
	if c.Activity != nil {
		g.activity(c)
	}
}

// inputField writes the conversion of one wire input field into in.
func (g *goGen) inputField(fl Field, owner string) {
	field := exported(fl.Name)
	t := fl.Type
	switch {
	case t.List:
		g.inputList(fl, owner)
	case t.Kind == Integer || t.Kind == Number || t.Kind == Boolean:
		g.inputNumeric(fl)
	case t.Kind == Money:
		g.inputMoney(fl)
	case t.Kind == Text || t.Kind == Email || t.Kind == Phone:
		g.inputText(fl)
	default:
		g.scalar("contractString(w."+field+")", "in."+field, fl, owner)
	}
}

// inputList writes the conversion of a list: a list of numbers or booleans is copied, any other is
// converted one by one, and the first bad one makes the whole field invalid.
func (g *goGen) inputList(fl Field, owner string) {
	field := exported(fl.Name)
	t := fl.Type
	if t.Kind == Integer || t.Kind == Number || t.Kind == Boolean {
		g.p("in.%s = append(%s{}, w.%s...)", field, goType(t, owner, fl.Name, inClean), field)
		g.listLimits(fl)
		return
	}
	g.p("in.%s = %s{}", field, goType(t, owner, fl.Name, inClean))
	g.p("for _, s := range w.%s {", field)
	one := Field{Name: fl.Name, Type: TypeRef{Kind: t.Kind, Choice: t.Choice}}
	g.p("var one %s", goType(one.Type, owner, fl.Name, inClean))
	g.p("before := len(bad)")
	g.scalar("s", "one", one, owner)
	g.p("if len(bad) > before { bad = bad[:before]; bad = append(bad, problem.Violation{Field: %q, Message: problem.InvalidValue}); break }", fl.Name)
	g.p("in.%s = append(in.%s, one)", field, field)
	g.p("}")
	g.listLimits(fl)
}

func (g *goGen) inputNumeric(fl Field) {
	field := exported(fl.Name)
	t := fl.Type
	if t.Optional {
		g.p("in.%s = w.%s", field, field)
	} else {
		g.p("if w.%s == nil { bad = append(bad, problem.Violation{Field: %q, Message: problem.MustNotBeEmpty}) } else { in.%s = *w.%s }", field, fl.Name, field, field)
	}
	if t.Min != nil || t.Max != nil {
		g.p("if w.%s != nil {", field)
		g.p("if m := problem.Range(float64(*w.%s), %s); m != \"\" { bad = append(bad, problem.Violation{Field: %q, Message: m}) }", field, limitArgs(t), fl.Name)
		g.p("}")
	}
}

func (g *goGen) inputMoney(fl Field) {
	field := exported(fl.Name)
	g.p("if m, present, msg := contractMoney(w.%s, w.currency); msg != \"\" {", field)
	g.p("bad = append(bad, problem.Violation{Field: %q, Message: msg})", fl.Name)
	g.p("} else if present {")
	if fl.Type.Optional {
		g.p("in.%s = &m", field)
	} else {
		g.p("in.%s = m", field)
		g.p(elseBranch)
		g.p("bad = append(bad, problem.Violation{Field: %q, Message: problem.MustNotBeEmpty})", fl.Name)
	}
	g.p("}")
}

// inputText writes the conversion of text: it is trimmed, so the handler gets what the person meant,
// and optional blank text is nil. An email address or a phone number is text the browser's rule takes,
// or a violation in its words.
func (g *goGen) inputText(fl Field) {
	field := exported(fl.Name)
	t := fl.Type
	g.p("if w.%s != nil {", field)
	g.p("if s := strings.TrimSpace(*w.%s); s != \"\" {", field)
	if t.Kind != Text {
		g.p("if m := problem.%s(s); m != \"\" { bad = append(bad, problem.Violation{Field: %q, Message: m}) }", exported(string(t.Kind)), fl.Name)
	}
	if t.Max != nil {
		least := int64(1)
		if t.Optional {
			least = 0
		}
		if t.Min != nil {
			least = *t.Min
		}
		g.p("if m := problem.TextLength(s, %d, %d); m != \"\" { bad = append(bad, problem.Violation{Field: %q, Message: m}) }", least, *t.Max, fl.Name)
	}
	if t.Optional {
		g.p("in.%s = &s", field)
	} else {
		g.p("in.%s = s", field)
	}
	g.p("}")
	g.p("}")
	if !t.Optional {
		g.p("if in.%s == \"\" { bad = append(bad, problem.Violation{Field: %q, Message: problem.MustNotBeBlank}) }", field, fl.Name)
	}
}

// amountsOf is the names of c's inputs that are amounts of money.
func amountsOf(c Command) []string {
	var out []string
	for _, fl := range c.Input {
		if fl.Type.Kind == Money {
			out = append(out, fl.Name)
		}
	}
	return out
}

// missing is the message for a value left out: text is blank, anything else is empty, in the browser's words
// (contracts/shapes.json).
func missing(t TypeRef) string {
	if t.Kind == Text || t.Kind == Email || t.Kind == Phone {
		return "problem.MustNotBeBlank"
	}
	return "problem.MustNotBeEmpty"
}

// listLimits writes a list's length check: empty with a min is MustNotBeEmpty, else problem.Range.
func (g *goGen) listLimits(fl Field) {
	t := fl.Type
	if t.Min == nil && t.Max == nil {
		return
	}
	field := exported(fl.Name)
	if t.Min != nil {
		g.p("if len(w.%s) == 0 { bad = append(bad, problem.Violation{Field: %q, Message: problem.MustNotBeEmpty}) } else", field, fl.Name)
	}
	g.p("if m := problem.Range(float64(len(w.%s)), %s); m != \"\" { bad = append(bad, problem.Violation{Field: %q, Message: m}) }", field, limitArgs(t), fl.Name)
}

// limitArgs is a TypeRef's limits as problem.Range's least and most.
func limitArgs(t TypeRef) string {
	arg := func(v *int64) string {
		if v == nil {
			return "nil"
		}
		return fmt.Sprintf("new(int64(%d))", *v)
	}
	return arg(t.Min) + ", " + arg(t.Max)
}

// activityName is the Go name of a command's activity record: thing.added is ThingAdded.
func activityName(a *Activity) string { return exported(a.Type) }

// placeholderKey is a placeholder's JSON member and Go field: its field's name, unless the input
// and the result both have one by that name.
func placeholderKey(a *Activity, p Path) string {
	for _, o := range a.Placeholders {
		if o.Field == p.Field && o.Source != p.Source {
			return p.Source + exported(p.Field)
		}
	}
	return p.Field
}

func (g *goGen) activity(c Command) {
	a := c.Activity
	name := activityName(a)
	g.p("// %s is what the %s command records: %q.", name, c.Name, a.Text)
	g.p(openStruct, name)
	for _, p := range a.Placeholders {
		key := placeholderKey(a, p)
		g.p("%s string `json:%q`", exported(key), key)
	}
	g.p("}")
	g.p("")
	g.p("// Type is the record's stored code.")
	g.p("func (%s) Type() string { return %q }", name, a.Type)
	g.p("")
	g.p("// Describe is the record's sentence, rendered from its fields.")
	var parts []string
	rest := a.Text
	for {
		loc := hole.FindStringSubmatchIndex(rest)
		if loc == nil {
			if rest != "" {
				parts = append(parts, fmt.Sprintf("%q", rest))
			}
			break
		}
		if loc[0] > 0 {
			parts = append(parts, fmt.Sprintf("%q", rest[:loc[0]]))
		}
		p := Path{Source: rest[loc[2]:loc[3]], Field: rest[loc[4]:loc[5]]}
		parts = append(parts, "a."+exported(placeholderKey(a, p)))
		rest = rest[loc[1]:]
	}
	recv := "a"
	if len(a.Placeholders) == 0 {
		recv = "_"
	}
	g.p("func (%s %s) Describe() string { return %s }", recv, name, strings.Join(parts, " + "))
	g.p("")
	g.p("func init() { activity.Register[%s]() }", name)
	g.p("")
}

func (g *goGen) recording() bool {
	for _, c := range g.f.Commands {
		if c.Activity != nil {
			return true
		}
	}
	return false
}

func (g *goGen) handlers() {
	g.p("// Handlers are the feature's endpoints, one method each, as its contract types them.")
	g.p("// The feature's Service implements them; Endpoints serves them.")
	g.p("type Handlers interface {")
	for _, q := range g.f.Queries {
		g.p("%s(%s) (page.Page[%s], error)", exported(q.Name), queryParams(q), q.Row)
	}
	for _, l := range g.f.Lookups {
		g.p("%s(%s) (%s, error)", exported(l.Name), lookupParams(l), goType(l.Result, "", "", inResult))
	}
	for _, c := range g.f.Commands {
		opener := callerParam
		if c.Link != "" {
			opener = linkParam
		}
		g.p("%s(ctx context.Context, tx pgx.Tx, %s, in %s) (%s, error)", exported(c.Name), opener, exported(c.Name), c.Result)
	}
	if g.recording() {
		g.p("// Now is the moment an activity is recorded at.")
		g.p("Now() time.Time")
	}
	g.p("}")
	g.p("")
}

// queryParams are the parameters of a query's handler.
func queryParams(q Query) string {
	params := readParams + callerParam + ", req page.Request"
	if q.Link != "" {
		params = readParams + linkParam + ", req page.Request"
	}
	if q.Search {
		params += ", search string"
	}
	if len(q.Args) > 0 {
		params += ", args " + exported(q.Name) + "Args"
	}
	return params
}

// lookupParams are the parameters of a lookup's handler.
func lookupParams(l Lookup) string {
	params := readParams + callerParam
	if l.Link != "" {
		params = readParams + linkParam
	}
	if len(l.Args) > 0 {
		params += ", args " + exported(l.Name) + "Args"
	}
	return params
}

// endpointNeeds is what the helpers after Endpoints must provide for the contract's fields.
type endpointNeeds struct {
	deref, time, money bool
}

// needs scans the contract for the helpers its fields call for.
func (g *goGen) needs() endpointNeeds {
	var n endpointNeeds
	var inputs [][]Field
	for _, q := range g.f.Queries {
		inputs = append(inputs, q.Args)
	}
	for _, l := range g.f.Lookups {
		inputs = append(inputs, l.Args)
	}
	for _, c := range g.f.Commands {
		inputs = append(inputs, c.Input)
		n.deref = n.deref || slices.ContainsFunc(c.Input, readsThroughPointer)
		n.money = n.money || slices.ContainsFunc(c.Input, func(fl Field) bool { return fl.Type.Kind == Money })
	}
	for _, fields := range inputs {
		n.time = n.time || slices.ContainsFunc(fields, func(fl Field) bool { return fl.Type.Kind == Time })
	}
	return n
}

// readsThroughPointer is whether a command's wire field arrives as a pointer that contractString reads.
func readsThroughPointer(fl Field) bool {
	switch fl.Type.Kind {
	case Text, Integer, Number, Boolean, Money:
		return false
	}
	return !fl.Type.List
}

// opener is how an endpoint is opened: its generic type's name, the key naming who may use it, the
// parameter its Run takes for them and the argument passed on.
func (g *goGen) opener(kind, permission, link string) (name, key, param, arg string) {
	if link != "" {
		return "Link" + kind, fmt.Sprintf("Link: %q", link), linkParam, "link"
	}
	return kind, "Permission: " + g.permissionRef(permission), callerParam, "caller"
}

// permissionRef is how generated code names a permission: the feature's own constant, or the
// literal for one another package declares.
func (g *goGen) permissionRef(name string) string {
	if slices.ContainsFunc(g.f.Permissions, func(p Permission) bool { return p.Name == name }) {
		return exported(name)
	}
	return fmt.Sprintf("%q", name)
}

func (g *goGen) endpoints() {
	g.p("// Endpoints serves h with the contract's names, permissions and events.")
	g.p("func Endpoints(h Handlers) []cqrs.Endpoint {")
	g.p("return []cqrs.Endpoint{")
	for _, q := range g.f.Queries {
		g.queryEndpoint(q)
	}
	for _, l := range g.f.Lookups {
		g.lookupEndpoint(l)
	}
	for _, c := range g.f.Commands {
		g.commandEndpoint(c)
	}
	g.p("}")
	g.p("}")
	g.p("")
	g.endpointHelpers(g.needs())
}

func (g *goGen) queryEndpoint(q Query) {
	wire := "cqrs.NoArgs"
	if len(q.Args) > 0 {
		wire = unexported(q.Name) + "ArgsWire"
	}
	kind, key, param, arg := g.opener("Query", q.Permission, q.Link)
	g.p(endpointOpen, kind, wire, q.Row)
	g.p("Name: %q, %s, DependsOn: []string{%s},", q.Name, key, quoted(q.DependsOn))
	direction := ""
	if q.DefaultSortDirection != "" {
		// Written only when the contract sets one, so a contract without it generates as before.
		direction = fmt.Sprintf(", DefaultSortDirection: %q", q.DefaultSortDirection)
	}
	g.p("Paging: page.Config{SortFields: []string{%s}, DefaultSort: %q%s, DefaultSize: %d, MaxSize: %d, NoTiebreak: true},", quoted(q.Sorts), q.DefaultSort, direction, q.PageSize, q.MaxPageSize)
	searchName, wName := "_", "_"
	call := "ctx, db, " + arg + ", req"
	if q.Search {
		searchName = "search"
		call += ", search"
	}
	if len(q.Args) > 0 {
		wName = "w"
		call += ", args"
	}
	g.p("Run: func(ctx context.Context, db page.Querier, %s, req page.Request, %s string, %s %s) (page.Page[%s], error) {", param, searchName, wName, wire, q.Row)
	if len(q.Args) > 0 {
		g.p("args, err := w.parse()")
		g.p("if err != nil { return page.Page[%s]{}, err }", q.Row)
	}
	g.p("return h.%s(%s)", exported(q.Name), call)
	g.p("},")
	g.p("},")
}

func (g *goGen) lookupEndpoint(l Lookup) {
	wire := "cqrs.NoArgs"
	if len(l.Args) > 0 {
		wire = unexported(l.Name) + "ArgsWire"
	}
	result := goType(l.Result, "", "", inResult)
	kind, key, param, arg := g.opener("Lookup", l.Permission, l.Link)
	g.p(endpointOpen, kind, wire, result)
	g.p("Name: %q, %s, DependsOn: []string{%s},", l.Name, key, quoted(l.DependsOn))
	if len(l.Args) > 0 {
		g.p("Run: func(ctx context.Context, db page.Querier, %s, w %s) (%s, error) {", param, wire, result)
		g.p("args, err := w.parse()")
		g.p("if err != nil { var zero %s; return zero, err }", result)
		g.p("return h.%s(ctx, db, %s, args)", exported(l.Name), arg)
	} else {
		g.p("Run: func(ctx context.Context, db page.Querier, %s, _ cqrs.NoArgs) (%s, error) {", param, result)
		g.p("return h.%s(ctx, db, %s)", exported(l.Name), arg)
	}
	g.p("},")
	g.p("},")
}

func (g *goGen) commandEndpoint(c Command) {
	wire := unexported(c.Name) + "Wire"
	emits := c.Emits
	if c.Activity != nil {
		emits = append(slices.Clone(emits), "activityRecorded")
	}
	kind, key, param, arg := g.opener("Command", c.Permission, c.Link)
	g.p(endpointOpen, kind, wire, c.Result)
	g.p("Name: %q, %s, Emits: []string{%s},", c.Name, key, quoted(emits))
	g.p("Run: func(ctx context.Context, tx pgx.Tx, %s, w %s) (%s, error) {", param, wire, c.Result)
	if c.Activity == nil {
		g.p("return h.%s(ctx, tx, %s, w.clean)", exported(c.Name), arg)
	} else {
		g.p("out, err := h.%s(ctx, tx, %s, w.clean)", exported(c.Name), arg)
		g.p("if err != nil { return out, err }")
		g.recordActivity(c)
		g.p("return out, nil")
	}
	g.p("},")
	g.p("},")
}

// endpointHelpers writes the helpers Endpoints calls, for what the contract's fields need.
func (g *goGen) endpointHelpers(n endpointNeeds) {
	if n.deref {
		g.p("// contractString is a wire field's text; absent is empty.")
		g.p("func contractString(s *string) string {")
		g.p("if s == nil { return \"\" }")
		g.p("return *s")
		g.p("}")
		g.p("")
	}
	if n.time {
		g.p("var contractTimeOfDay = regexp.MustCompile(%q)", hhmm)
		g.p("")
	}
	if n.money {
		g.p("// contractMoney reads an amount: absent or null is not present; one that is not roux's shape, is negative or is")
		g.p("// in another currency than the organization's answers its message, in the browser's words (contracts/money.json).")
		g.p("func contractMoney(raw json.RawMessage, currency money.Currency) (m money.Money, present bool, message string) {")
		g.p("if len(raw) == 0 || string(raw) == \"null\" { return m, false, \"\" }")
		g.p("if err := json.Unmarshal(raw, &m); err != nil { return m, true, money.MustBeAnAmount }")
		g.p("if v := money.Check(\"\", m, money.PositiveOrZero, money.In(currency)); len(v) > 0 { return m, true, v[0].Message }")
		g.p("return m, true, \"\"")
		g.p("}")
		g.p("")
	}
}

// fieldOf finds a command's input or result field.
func (g *goGen) fieldOf(c Command, p Path) (Field, bool) {
	fields := c.Input
	if p.Source == "result" {
		for _, t := range g.f.Types {
			if t.Name == c.Result {
				fields = t.Fields
			}
		}
	}
	for _, fl := range fields {
		if fl.Name == p.Field {
			return fl, true
		}
	}
	return Field{}, false
}

// valueOf is the Go expression of a path in a command's Run: the clean input or the result.
func valueOf(p Path) string {
	if p.Source == "input" {
		return "w.clean." + exported(p.Field)
	}
	return "out." + exported(p.Field)
}

// placeholderValue writes the assignment of one placeholder of a command's activity record.
func (g *goGen) placeholderValue(c Command, p Path) {
	fl, _ := g.fieldOf(c, p)
	v := valueOf(p)
	key := "rec." + exported(placeholderKey(c.Activity, p))
	if fl.Type.Optional {
		g.p("if %s != nil {", v)
		v = "(*" + v + ")"
	}
	switch {
	case fl.Type.Kind == ID:
		g.p("%s = %s.String()", key, v)
	case fl.Type.Kind == Date && p.Source == "input":
		g.p("%s = %s.Format(time.DateOnly)", key, v)
	case fl.Type.Kind == Moment:
		g.p("%s = %s.Format(time.RFC3339)", key, v)
	case fl.Type.Kind == Integer:
		g.p("%s = strconv.FormatInt(%s, 10)", key, v)
	case fl.Type.Kind == Number:
		g.p("%s = strconv.FormatFloat(%s, 'f', -1, 64)", key, v)
	case fl.Type.Kind == Boolean:
		g.p("%s = strconv.FormatBool(%s)", key, v)
	case fl.Type.Kind == Choice:
		g.p("%s = string(%s)", key, v)
	default:
		g.p("%s = %s", key, v)
	}
	if fl.Type.Optional {
		g.p("}")
	}
}

func (g *goGen) recordActivity(c Command) {
	a := c.Activity
	g.p("rec := %s{}", activityName(a))
	for _, p := range a.Placeholders {
		g.placeholderValue(c, p)
	}
	if len(a.Related) == 0 {
		g.p("if err := activity.Append(ctx, tx, h.Now(), %s, rec); err != nil { return out, err }", valueOf(a.Anchor))
		return
	}
	g.p("var related []uuid.UUID")
	for _, p := range a.Related {
		fl, _ := g.fieldOf(c, p)
		if fl.Type.List {
			g.p("related = append(related, %s...)", valueOf(p))
		} else {
			g.p("related = append(related, %s)", valueOf(p))
		}
	}
	g.p("if err := activity.Append(ctx, tx, h.Now(), %s, rec, related...); err != nil { return out, err }", valueOf(a.Anchor))
}
