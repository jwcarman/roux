package appfile

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
)

// ErrInSidebar is AddNavEntry's answer for an entry the sidebar has already (its place or its label).
var ErrInSidebar = errors.New("appfile: the sidebar has that entry already")

// AddNavEntry is app.json with the entry at the end of the sidebar, written in roux's layout (two-space
// indent, keys in app.json's order). It refuses an app.json that does not parse, and a place or label
// the sidebar has already (ErrInSidebar).
func AddNavEntry(data []byte, e NavEntry) ([]byte, error) {
	f, findings := Parse(data)
	if len(findings) > 0 {
		return nil, fmt.Errorf("app.json is wrong, so the sidebar entry was not added: %s; fix it (go tool roux check)", findings[0])
	}
	for _, n := range f.Nav {
		if n.To == e.To || n.Label == e.Label {
			return nil, fmt.Errorf("%w: %s (%s)", ErrInSidebar, n.Label, n.To)
		}
	}
	f.Nav = append(f.Nav, e)
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(f); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}
