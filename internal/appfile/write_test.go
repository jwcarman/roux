package appfile

import (
	"errors"
	"strings"
	"testing"
)

func TestAddNavEntryKeepsOrderAndIndent(t *testing.T) {
	out, err := AddNavEntry([]byte(plumbing), NavEntry{Label: "Labels", To: "/labels", Icon: "list", Permission: "jobs.read", Description: "The labels."})
	if err != nil {
		t.Fatal(err)
	}
	f := parse(t, string(out))
	if last := f.Nav[len(f.Nav)-1]; last.Label != "Labels" || last.To != "/labels" || len(f.Nav) != 6 || len(f.Roles) != 4 {
		t.Fatalf("nav %+v", f.Nav)
	}
	s := string(out)
	if !strings.HasPrefix(s, "{\n  \"name\": \"Northside Plumbing\",\n  \"roles\": [\n    {\n      \"id\": \"superadmin\",") || !strings.HasSuffix(s, "}\n") {
		t.Errorf("layout:\n%s", s)
	}
	if strings.Index(s, `"roles"`) > strings.Index(s, `"nav"`) || strings.Index(s, `"label": "Labels"`) > strings.Index(s, `"description": "The labels."`) {
		t.Errorf("key order:\n%s", s)
	}
}

func TestAddNavEntryRefusesADuplicate(t *testing.T) {
	for name, e := range map[string]NavEntry{
		"to":    {Label: "Work", To: "/jobs", Icon: "list", Description: "x"},
		"label": {Label: "Jobs", To: "/work", Icon: "list", Description: "x"},
	} {
		if _, err := AddNavEntry([]byte(plumbing), e); !errors.Is(err, ErrInSidebar) {
			t.Errorf("same %s: %v", name, err)
		}
	}
}

func TestAddNavEntryRefusesAnAppJSONItCannotRead(t *testing.T) {
	_, err := AddNavEntry([]byte(edit(t, `"name": "Northside Plumbing",`, `"name": "Northside Plumbing", "colour": 1,`)), NavEntry{Label: "L", To: "/l"})
	if err == nil || !strings.Contains(err.Error(), "go tool roux check") {
		t.Fatalf("err %v", err)
	}
}
