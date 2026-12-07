package scaffold

import (
	"slices"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

func ptr(n int64) *int64 { return &n }

func TestExampleFitsTheRules(t *testing.T) {
	short := exampleOf("code", contract.TypeRef{Kind: contract.Text, Max: ptr(3)}, asTyped).(string)
	if len(short) > 3 || short == "" {
		t.Errorf("a text of at most 3 is %q", short)
	}
	long := exampleOf("note", contract.TypeRef{Kind: contract.Text, Min: ptr(12)}, asTyped).(string)
	if len(long) < 12 {
		t.Errorf("a text of at least 12 is %q", long)
	}
	for _, c := range []struct {
		t    contract.TypeRef
		side side
		want any
	}{
		{contract.TypeRef{Kind: contract.Money}, asTyped, "12.50"},
		{contract.TypeRef{Kind: contract.Money}, asAnswered, map[string]any{"minorUnits": 1250, "currency": "USD"}},
		{contract.TypeRef{Kind: contract.Time}, asTyped, "09:30"},
		{contract.TypeRef{Kind: contract.Time}, asAnswered, "09:30:00"},
		{contract.TypeRef{Kind: contract.Moment}, asAnswered, "2026-01-15T14:30:00Z"},
		{contract.TypeRef{Kind: contract.Email}, asTyped, "pat@example.com"},
		{contract.TypeRef{Kind: contract.Choice, Choice: []string{"gray", "red"}}, asTyped, "gray"},
		{contract.TypeRef{Kind: contract.Boolean}, asTyped, true},
		{contract.TypeRef{Kind: contract.ID}, asAnswered, "label-1"},
	} {
		got := exampleOf("label", c.t, c.side)
		if m, ok := c.want.(map[string]any); ok {
			gm, _ := got.(map[string]any)
			if gm["minorUnits"] != m["minorUnits"] || gm["currency"] != m["currency"] {
				t.Errorf("exampleOf(%v) = %v, want %v", c.t.Kind, got, c.want)
			}
		} else if got != c.want {
			t.Errorf("exampleOf(%v, %v) = %v, want %v", c.t.Kind, c.side, got, c.want)
		}
	}
}

func TestWhatIsShown(t *testing.T) {
	for _, f := range []contract.Field{
		{Name: "id", Type: contract.TypeRef{Kind: contract.ID}},
		{Name: "version", Type: contract.TypeRef{Kind: contract.Integer}},
		{Name: "customerId", Type: contract.TypeRef{Kind: contract.ID}},
		{Name: "tags", Type: contract.TypeRef{Kind: contract.Text, List: true}},
		{Name: "address", Type: contract.TypeRef{Kind: contract.Named, Name: "Address"}},
	} {
		if shown(f) {
			t.Errorf("%s is shown", f.Name)
		}
	}
	if !shown(contract.Field{Name: "name", Type: contract.TypeRef{Kind: contract.Text}}) {
		t.Error("a text is not shown")
	}
}

func TestFormatOfEachKind(t *testing.T) {
	for kind, want := range map[contract.Kind]string{
		contract.Money: "money", contract.Date: "date", contract.Moment: "moment", contract.Time: "time",
		contract.Integer: "number", contract.Number: "number", contract.Boolean: "boolean", contract.Text: "",
		contract.Email: "", contract.Phone: "",
	} {
		if got := formatOf(contract.TypeRef{Kind: kind}); got != want {
			t.Errorf("formatOf(%s) = %q, want %q", kind, got, want)
		}
	}
	if got := formatOf(contract.TypeRef{Kind: contract.Choice, Choice: []string{"a"}}); got != "badge" {
		t.Errorf("a choice is %q", got)
	}
	delivery := contract.TypeRef{Kind: contract.Choice, Choice: slices.Clone(contract.DeliveryStates)}
	if got := formatOf(delivery); got != "delivery" {
		t.Errorf("a delivery is %q", got)
	}
}

func TestFieldOfEachKind(t *testing.T) {
	for kind, want := range map[contract.Kind]fieldSpec{
		contract.Text:    {Component: "TextField"},
		contract.Email:   {Component: "TextField", Type: "email"},
		contract.Phone:   {Component: "TextField", Type: "tel"},
		contract.Date:    {Component: "DateTimeInput", Type: "date"},
		contract.Time:    {Component: "DateTimeInput", Type: "time"},
		contract.Integer: {Component: "NumberInput"},
		contract.Number:  {Component: "NumberInput"},
		contract.Money:   {Component: "MoneyInput"},
		contract.Moment:  {Component: "DateTimeInput", Type: "datetime"},
		contract.Boolean: {Component: "Checkbox"},
	} {
		got, ok := fieldOf(contract.TypeRef{Kind: kind})
		if !ok || got.Component != want.Component || got.Type != want.Type {
			t.Errorf("fieldOf(%s) = %+v, %v; want %+v", kind, got, ok, want)
		}
	}
	choice, ok := fieldOf(contract.TypeRef{Kind: contract.Choice, Choice: []string{"gray", "red"}})
	if !ok || choice.Component != "Select" || !slices.Equal(choice.Options, []string{"gray", "red"}) {
		t.Errorf("a choice is %+v", choice)
	}
	if tags, ok := fieldOf(contract.TypeRef{Kind: contract.Text, List: true}); !ok || tags.Component != "CheckboxGroup" {
		t.Errorf("a text list is %+v", tags)
	}
	for _, no := range []contract.TypeRef{{Kind: contract.ID}, {Kind: contract.Named, Name: "X"}, {Kind: contract.Integer, List: true}} {
		if _, ok := fieldOf(no); ok {
			t.Errorf("%+v is a field", no)
		}
	}
}

func TestExampleNumbersFitTheirLimits(t *testing.T) {
	five, one := int64(5), int64(1)
	if got := exampleOf("seats", contract.TypeRef{Kind: contract.Integer, Min: &five}, asTyped); got != int64(5) && got != 5 {
		t.Errorf("an integer of at least 5 is %v", got)
	}
	if got := exampleOf("ratio", contract.TypeRef{Kind: contract.Number, Max: &one}, asTyped); got != float64(1) && got != 1 {
		t.Errorf("a number of at most 1 is %v", got)
	}
}

func TestAPhoneTypedIntoAFormIsSentAsItsFieldSendsIt(t *testing.T) {
	got := expected(contract.Field{Name: "phone", Type: contract.TypeRef{Kind: contract.Phone}})
	if got != `"+16145550100"` {
		t.Errorf("expected = %s, want the number as the tel field sends it, \"+16145550100\"", got)
	}
}
