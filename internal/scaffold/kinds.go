package scaffold

import (
	"slices"
	"strings"

	"github.com/jwcarman/roux/internal/contract"
)

// shown is whether a page shows the field: not the record's id or version, not another record's
// id (a raw UUID means nothing to a person), not a list or an object.
func shown(f contract.Field) bool {
	return f.Name != "id" && f.Name != "version" && f.Type.Kind != contract.ID && f.Type.Scalar()
}

// isDelivery is whether a choice is the contract's delivery word (roux_delivery's states).
func isDelivery(t contract.TypeRef) bool {
	return t.Kind == contract.Choice && slices.Equal(t.Choice, contract.DeliveryStates)
}

// formatOf is the catalog's format for a column or DataList item showing a field of the kind; "" is
// plain text.
func formatOf(t contract.TypeRef) string {
	switch t.Kind {
	case contract.Money, contract.Date, contract.Moment, contract.Time, contract.Boolean:
		return string(t.Kind)
	case contract.Integer, contract.Number:
		return "number"
	case contract.Choice:
		if isDelivery(t) {
			return "delivery"
		}
		return "badge"
	default:
		return ""
	}
}

// fieldSpec is the catalog field that edits a value of a kind.
type fieldSpec struct {
	Component, Type string
	Options         []string
}

// fieldOf is the field that edits a command input of the kind; false for one a page can't offer by
// itself (an id, which needs a choices lookup; an object; a list of anything but text).
func fieldOf(t contract.TypeRef) (fieldSpec, bool) {
	if t.List {
		if t.Kind == contract.Text {
			return fieldSpec{Component: "CheckboxGroup"}, true
		}
		return fieldSpec{}, false
	}
	switch t.Kind {
	case contract.Text:
		return fieldSpec{Component: "TextField"}, true
	case contract.Email:
		return fieldSpec{Component: "TextField", Type: "email"}, true
	case contract.Phone:
		return fieldSpec{Component: "TextField", Type: "tel"}, true
	case contract.Date, contract.Time:
		return fieldSpec{Component: "DateTimeInput", Type: string(t.Kind)}, true
	case contract.Integer, contract.Number:
		return fieldSpec{Component: "NumberInput"}, true
	case contract.Money:
		return fieldSpec{Component: "MoneyInput"}, true
	case contract.Moment:
		return fieldSpec{Component: "DateTimeInput", Type: "datetime"}, true
	case contract.Boolean:
		return fieldSpec{Component: "Checkbox"}, true
	case contract.Choice:
		return fieldSpec{Component: "Select", Options: slices.Clone(t.Choice)}, true
	default:
		return fieldSpec{}, false
	}
}

// emptyOf is a field's value before anything is typed: what a draft's first value holds.
func emptyOf(t contract.TypeRef) any {
	switch {
	case t.List:
		return []string{}
	case t.Kind == contract.Integer || t.Kind == contract.Number:
		return nil
	case t.Kind == contract.Boolean:
		return false
	default:
		return ""
	}
}

// side is which side of the wire an example value is for: as the server answers it, or as a person
// types it into its field.
type side int

const (
	asAnswered side = iota
	asTyped
)

// exampleOf is a value of the kind that its rules take, for a generated test: a text or a number
// within its min and max, an amount as the server answers it or as it is typed.
func exampleOf(name string, t contract.TypeRef, s side) any {
	switch t.Kind {
	case contract.Text:
		return exampleText(name, t)
	case contract.Email:
		return "pat@example.com"
	case contract.Phone:
		return "614-555-0100"
	case contract.Integer:
		return within(int64(3), t, func(bound int64) int64 { return bound })
	case contract.Number:
		return within(2.5, t, func(bound int64) float64 { return float64(bound) })
	case contract.Boolean:
		return true
	case contract.Date:
		return "2026-01-15"
	case contract.Time:
		return s.pick("09:30", "09:30:00")
	case contract.Moment:
		return s.pick("2026-01-15T09:30", "2026-01-15T14:30:00Z")
	case contract.Money:
		return s.pick("12.50", map[string]any{"minorUnits": 1250, "currency": "USD"})
	case contract.Choice:
		return t.Choice[0]
	case contract.ID:
		return name + "-1"
	default:
		return nil
	}
}

// pick is typed as it is typed into a field, answered as the server answers it.
func (s side) pick(typed, answered any) any {
	if s == asTyped {
		return typed
	}
	return answered
}

// exampleText is an example text for the field, padded or cut to its min and max length.
func exampleText(name string, t contract.TypeRef) string {
	text := "Example " + strings.ToLower(wordsOf(name))
	if t.Min != nil && int64(len(text)) < *t.Min {
		text += strings.Repeat("x", int(*t.Min)-len(text))
	}
	if t.Max != nil && int64(len(text)) > *t.Max {
		text = text[:*t.Max]
	}
	return text
}

// within is n kept within the type's min and max, as of converts them.
func within[N int64 | float64](n N, t contract.TypeRef, of func(int64) N) N {
	if t.Min != nil && n < of(*t.Min) {
		n = of(*t.Min)
	}
	if t.Max != nil && n > of(*t.Max) {
		n = of(*t.Max)
	}
	return n
}
