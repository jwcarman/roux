// Package contract reads an app's contract files (<feature>.contract.json, one per feature
// package) and writes what they generate: each package's contract.gen.go and the app's
// frontend/src/contract.gen.ts and permissions.gen.ts. The contract is the source of truth; the
// generated Go makes code that disagrees with it fail to compile. cmd/roux and rouxtest.Generated
// are its callers.
package contract

// Set is every contract under a module, checked together: endpoint names are unique across it,
// and a permission is one some contract (or roux) declares.
type Set struct {
	// Features are sorted by Dir.
	Features []Feature
}

// Feature is one contract file and the Go package beside it.
type Feature struct {
	// Path is the contract file, Dir its directory, both relative to the module root.
	Path, Dir string
	// Package is the Go package name in Dir.
	Package     string
	Permissions []Permission
	Types       []Type
	Queries     []Query
	Lookups     []Lookup
	Commands    []Command
}

// Permission is one the feature declares, with what it allows in plain words.
type Permission struct{ Name, Meaning string }

// Type is a named object type; its fields keep the file's order.
type Type struct {
	Name   string
	Fields []Field
}

// Field is a member of a type, an arg or an input field: its JSON name and its type.
type Field struct {
	Name string
	Type TypeRef
}

// Kind is what a TypeRef is.
type Kind string

// The kinds a field may have.
const (
	Text    Kind = "text"
	Email   Kind = "email" // an email address: text the browser's email() rule takes (problem.Email)
	Phone   Kind = "phone" // a phone number: text the browser's phone() rule takes (problem.Phone)
	Integer Kind = "integer"
	Number  Kind = "number"
	Boolean Kind = "boolean"
	ID      Kind = "id"
	Date    Kind = "date"
	Time    Kind = "time"
	Moment  Kind = "moment"
	Money   Kind = "money"
	Choice  Kind = "choice"
	Named   Kind = "named"
)

// DeliveryStates are the words of the type word delivery: roux_delivery's state, which a record's view
// left joins. A delivery is a choice of them, and the catalog's delivery format shows each in roux's words.
var DeliveryStates = []string{"delivered", "sent", "sending", "not_delivered"}

// scalars are the kinds that are a single word.
var scalars = []Kind{Text, Email, Phone, Integer, Number, Boolean, ID, Date, Time, Moment, Money}

// TypeRef is a field's type. A Named one names a type of the feature, or roux's (Package "users").
type TypeRef struct {
	Kind     Kind
	Name     string   // a Named type's name
	Package  string   // a roux type's package; "" for the feature's own
	Choice   []string // a Choice's words
	Optional bool
	List     bool
	// Min and Max are a command input's limits (nil is none): a text's length, a number's value, a list's length.
	Min, Max *int64
}

// Scalar is whether the type is a single value: not an object, not a list.
func (r TypeRef) Scalar() bool { return r.Kind != Named && !r.List }

// Query is a paged read.
type Query struct {
	Name, Permission string
	// Link is the kind of emailed link that opens it, in place of a permission ("estimate").
	Link        string
	DependsOn   []string
	Args        []Field
	Row         string
	Sorts       []string
	DefaultSort string
	// DefaultSortDirection is the direction when none is asked for: "ASC", "DESC", or "" for ASC.
	DefaultSortDirection string
	// PageSize and MaxPageSize are a page's size when none is asked for, and the most it may
	// be; page's defaults (20 and 100) when zero.
	PageSize, MaxPageSize int
	Search                bool
}

// Lookup is a read of one value.
type Lookup struct {
	Name, Permission string
	// Link is the kind of emailed link that opens it, in place of a permission ("estimate").
	Link      string
	DependsOn []string
	Args      []Field
	Result    TypeRef
}

// Command is a change.
type Command struct {
	Name, Permission string
	// Link is the kind of emailed link that opens it, in place of a permission ("estimate").
	Link     string
	Emits    []string
	Input    []Field
	Result   string
	Activity *Activity
}

// Activity is the line a command records.
type Activity struct {
	Type, Text   string
	Anchor       Path
	Related      []Path
	Placeholders []Path // in the order they appear in Text, each once
}

// Path names a field of a command's input or result: {input.title} is {Source: "input", Field: "title"}.
type Path struct{ Source, Field string }

func (p Path) String() string { return p.Source + "." + p.Field }
