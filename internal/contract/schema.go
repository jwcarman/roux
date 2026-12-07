package contract

import (
	"encoding/json"
	"errors"
	"strings"
)

// schema is a JSON Schema, as contract.gen.json holds one.
type schema = map[string]any

// The schemas of roux's value types, as roux-web's surface types name them (ROUX_VALUE_TYPES in
// annotations.ts): a surface's path typed by one is written by its title.
var (
	moneySchema = schema{"title": "Money", "type": "object",
		"properties": schema{"minorUnits": schema{"type": "integer"}, "currency": schema{"type": "string"}},
		"required":   []string{"minorUnits", "currency"}}
	paginationSchema = schema{"title": "Pagination", "type": "object",
		"properties": schema{
			"pageIndex": schema{"type": "integer"}, "pageSize": schema{"type": "integer"},
			"totalElementCount": schema{"type": "integer"}, "totalPageCount": schema{"type": "integer"},
			"hasNext": schema{"type": "boolean"}, "hasPrevious": schema{"type": "boolean"},
		},
		"required": []string{"pageIndex", "pageSize", "totalElementCount", "totalPageCount", "hasNext", "hasPrevious"}}
)

// rouxFields are the fields of roux's types a contract may name, by their Go name, as rouxTS has them.
var rouxFields = map[string][]Field{
	"users.Member": {{"id", TypeRef{Kind: ID}}, {"name", TypeRef{Kind: Text}}, {"active", TypeRef{Kind: Boolean}}},
	"activity.Entry": {{"id", TypeRef{Kind: ID}}, {"occurredAt", TypeRef{Kind: Moment}}, {"type", TypeRef{Kind: Text}},
		{"description", TypeRef{Kind: Text}}, {"actorId", TypeRef{Kind: ID, Optional: true}},
		{"actorName", TypeRef{Kind: Text}}, {"details", TypeRef{Kind: Named, Name: "unknown", Package: "json"}}},
}

// schemaFile collects the JSON Schemas of one app's contracts.
type schemaFile struct {
	types map[string][]Field
}

// SchemaFile is the app's frontend/src/contract.gen.json: the JSON Schema of every query's and
// lookup's args and answer (a page of rows for a query, the record for a lookup), each query's sorts
// and whether it searches, and every command's input, typed as contract.gen.ts types them. roux-surface-types reads it to check a
// surface's data against the contracts.
func SchemaFile(s Set) ([]byte, error) {
	f := schemaFile{types: map[string][]Field{}}
	for _, feat := range s.Features {
		for _, ty := range feat.Types {
			f.types[ty.Name] = ty.Fields
		}
	}
	queries, commands := schema{}, schema{}
	for _, feat := range s.Features {
		for _, q := range feat.Queries {
			pkg, name, ok := strings.Cut(q.Row, ".")
			if !ok {
				pkg, name = "", q.Row
			}
			row := f.ref(TypeRef{Kind: Named, Package: pkg, Name: name})
			queries[q.Name] = schema{"kind": "query", "sorts": q.Sorts, "search": q.Search, "args": f.object(withToken(q.Link, q.Args), tsArgs),
				"answer": schema{"type": "object", "properties": schema{"data": schema{"type": "array", "items": row},
					"pagination": paginationSchema}, "required": []string{"data", "pagination"}}}
		}
		for _, l := range feat.Lookups {
			queries[l.Name] = schema{"kind": "lookup", "args": f.object(withToken(l.Link, l.Args), tsArgs), "answer": f.ref(l.Result)}
		}
		for _, c := range feat.Commands {
			commands[c.Name] = schema{"input": f.object(withToken(c.Link, c.Input), tsInput)}
		}
	}
	out, err := json.MarshalIndent(schema{"version": 1, "queries": queries, "commands": commands}, "", "  ")
	if err != nil {
		return nil, errors.New("contract: writing contract.gen.json: " + err.Error())
	}
	return append(out, '\n'), nil
}

// object is the schema of fields on one side: an answer requires every field (an optional one may
// be null); args and an input require only what is neither optional nor a list, as contract.gen.ts
// marks them.
func (f schemaFile) object(fields []Field, side tsSide) schema {
	props := schema{}
	required := []string{}
	for _, fl := range fields {
		props[fl.Name] = f.field(fl.Type, side)
		if side == tsResult || (!fl.Type.Optional && !fl.Type.List) {
			required = append(required, fl.Name)
		}
	}
	out := schema{"type": "object", "properties": props}
	if len(required) > 0 {
		out["required"] = required
	}
	return out
}

// field is one field's schema on a side: args are text (a choice its words), as the URL holds
// them; an input's choice is text, as a form sends it.
func (f schemaFile) field(t TypeRef, side tsSide) schema {
	switch {
	case side == tsArgs && t.Kind == Choice:
		return schema{"type": "string", "enum": t.Choice}
	case side == tsArgs:
		return schema{"type": "string"}
	case side == tsInput && t.Kind == Choice:
		t.Kind = Text
	}
	if side != tsResult {
		t.Optional = false
	}
	return f.ref(t)
}

// ref is a type's schema: a list its items', an optional one also null.
func (f schemaFile) ref(t TypeRef) schema {
	var base schema
	switch t.Kind {
	case Integer:
		base = schema{"type": "integer"}
	case Number:
		base = schema{"type": "number"}
	case Boolean:
		base = schema{"type": "boolean"}
	case Choice:
		base = schema{"type": "string", "enum": t.Choice}
	case Date:
		base = schema{"title": "IsoDate", "type": "string", "format": "date"}
	case Money:
		base = moneySchema
	case Named:
		base = f.named(t)
	default:
		base = schema{"type": "string"}
	}
	switch {
	case t.List:
		return schema{"type": "array", "items": base}
	case t.Optional:
		return nullable(base)
	}
	return base
}

// named is a named type's schema: the feature's own or roux's; json.unknown is any value.
func (f schemaFile) named(t TypeRef) schema {
	if t.Package == "json" {
		return schema{}
	}
	fields, ok := f.types[t.Name]
	if t.Package != "" {
		fields, ok = rouxFields[t.Package+"."+t.Name]
	}
	if !ok {
		return schema{}
	}
	return f.object(fields, tsResult)
}

// nullable is base or null: a plain type takes "null" beside it, an object or a choice an anyOf.
func nullable(base schema) schema {
	if typ, ok := base["type"].(string); ok && typ != "object" && base["enum"] == nil && base["title"] == nil {
		return schema{"type": []string{typ, "null"}}
	}
	return schema{"anyOf": []schema{base, {"type": "null"}}}
}
