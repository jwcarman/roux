package scaffold

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/jwcarman/roux/internal/contract"
)

// formFields is a field for each input, on base/<input>, and their ids (prefix + the input's name:
// draftName).
func formFields(prefix, base string, inputs []contract.Field) ([]obj, []string) {
	var fields []obj
	var ids []string
	for _, in := range inputs {
		spec, _ := fieldOf(in.Type)
		id := prefix + pascalOf(in.Name)
		field := obj{{"id", id}, {"component", spec.Component}, {"label", wordsOf(in.Name)}}
		if spec.Type != "" {
			field = append(field, kv{"type", spec.Type})
		}
		if spec.Component == "Select" {
			field = append(field, kv{"placeholder", "Choose " + article(strings.ToLower(wordsOf(in.Name)))})
		}
		field = append(field, kv{"value", at(base + "/" + in.Name)})
		if spec.Component == "MoneyInput" {
			// The contract refuses a negative amount, so the field does too, before it is sent.
			field = append(field, kv{"min", 0})
		}
		if spec.Component == "Select" {
			field = append(field, kv{"options", optionsOf(spec.Options)})
		}
		if spec.Component == "CheckboxGroup" {
			field = append(field, kv{"options", []obj{}})
		}
		fields = append(fields, field)
		ids = append(ids, id)
	}
	return fields, ids
}

// form is a Form (id) of the fields (ids) in a Column (fieldsID), submitted by its solid Button
// (button), its one action.
func form(id, fieldsID string, ids []string, button string) []obj {
	return []obj{
		{{"id", id}, {"component", "Form"}, {"child", fieldsID}, {"submit", button}, {"actions", []string{button}}},
		{{"id", fieldsID}, {"component", "Column"}, {"children", ids}},
	}
}

// submit is a Form's solid Button sending each path under base as the input of that name.
func submit(id, label, event, base string, sends []string, also ...kv) obj {
	context := obj(also)
	for _, name := range sends {
		context = append(context, kv{name, at(base + "/" + name)})
	}
	return obj{{"id", id}, {"component", "Button"}, {"label", label}, {"variant", "solid"}, {"action", obj{{"event", obj{{"name", event}, {"context", context}}}}}}
}

func namesOf(fields []contract.Field) []string {
	names := make([]string, len(fields))
	for i, f := range fields {
		names[i] = f.Name
	}
	return names
}

// exampleObject is a TypeScript literal of the type, each field an example the server could answer:
// a list empty, an optional object null, a users.Member as roux answers one, the version 0.
func exampleObject(f contract.Feature, t contract.Type) string {
	return tsObject(t.Fields, func(field contract.Field) string {
		switch {
		case field.Name == "version":
			return "0"
		case field.Type.List:
			return "[]"
		case field.Type.Kind == contract.Named && field.Type.Optional:
			return "null"
		case field.Type.Kind == contract.Named && field.Type.Package == "users" && field.Type.Name == "Member":
			return fmt.Sprintf("{ id: %s, name: %s, active: true }", tsValue(field.Name+"-1"), tsValue("Example "+strings.ToLower(wordsOf(field.Name))))
		case field.Type.Kind == contract.Named:
			return exampleObject(f, typeOf(f, field.Type.Name))
		default:
			return tsValue(exampleOf(field.Name, field.Type, asAnswered))
		}
	})
}

// textLike is whether a field shows as the text it holds.
func textLike(t contract.TypeRef) bool {
	return t.Kind == contract.Text || t.Kind == contract.Email || t.Kind == contract.Phone
}

// findRow waits for the record's first shown text, or for the table when it has none.
func findRow(t contract.Type) string {
	for _, f := range t.Fields {
		if shown(f) && textLike(f.Type) {
			return fmt.Sprintf("    expect(await screen.findByText(%s, {}, { timeout: 5000 })).toBeInTheDocument();\n",
				tsValue(exampleOf(f.Name, f.Type, asAnswered)))
		}
	}
	return "    expect(await screen.findByRole(\"table\", {}, { timeout: 5000 })).toBeInTheDocument();\n"
}

// expected is an input's value in the command's body after fill: a phone as its tel field sends it
// (+1 and the digits), a matcher where the browser's zone decides it (a time, a moment) or the
// organization's currency does. A matcher is typed any, which
// lint refuses in an object literal, so it is cast to unknown.
func expected(in contract.Field) string {
	switch {
	case in.Type.List:
		return "[]"
	case in.Type.Kind == contract.Money:
		return "expect.objectContaining({ minorUnits: 1250 }) as unknown"
	case in.Type.Kind == contract.Phone:
		return `"+16145550100"`
	case in.Type.Kind == contract.Time || in.Type.Kind == contract.Moment:
		return "expect.any(String) as unknown"
	default:
		return tsValue(exampleOf(in.Name, in.Type, asTyped))
	}
}

// fillFields types an example into each field the form sends, found by the label the surface gives
// it, as a person would; an input no field edits is sent as first set.
func fillFields(container string, sends []formField) string {
	var b strings.Builder
	for _, f := range sends {
		label := "/^" + regexp.QuoteMeta(f.label) + "/"
		switch f.component {
		case "":
		case "Checkbox":
			fmt.Fprintf(&b, "    await userEvent.click(within(%s).getByText(%q));\n", container, f.label)
		case "Select":
			// a2ui-chakra's Select is a searchable combobox: open it, then pick the first option by its label.
			option := optionLabel(f.input.Type.Choice[0])
			fmt.Fprintf(&b, "    await userEvent.click(within(%s).getByRole(\"combobox\", { name: %s }));\n", container, label)
			fmt.Fprintf(&b, "    await userEvent.click(await within(%s).findByRole(\"option\", { name: %s }));\n", container, tsValue(option))
		case "CheckboxGroup":
			// Nothing to choose from until its options are bound: it is sent empty.
		default:
			fmt.Fprintf(&b, "    await userEvent.type(within(%s).getByLabelText(%s), %s);\n", container, label, tsValue(fmt.Sprint(exampleOf(f.input.Name, f.input.Type, asTyped))))
		}
	}
	return b.String()
}

// sentFrom is what the command is sent once fillFields has filled the form: each input as its rule
// reads it, one no field edits as first set.
func sentFrom(sends []formField) string {
	parts := make([]string, len(sends))
	for i, f := range sends {
		value := expected(f.input)
		if f.component == "" || f.component == "CheckboxGroup" {
			value = tsValue(emptyOf(f.input.Type))
		}
		parts[i] = f.input.Name + ": " + value
	}
	return "{ " + strings.Join(parts, ", ") + " }"
}

// exampleResult is a TypeScript literal of a lookup's answer: an example of its type, a list empty.
func exampleResult(f contract.Feature, t contract.TypeRef) string {
	switch {
	case t.List:
		return "[]"
	case t.Kind == contract.Named:
		return exampleObject(f, typeOf(f, t.Name))
	default:
		return tsValue(exampleOf("value", t, asAnswered))
	}
}
