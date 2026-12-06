package scaffold

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// customers is testdata/kept: a contract whose list page a designer drew before its binding.
func customers(t *testing.T) contract.Set {
	t.Helper()
	set, err := contract.Load("testdata/kept")
	if err != nil {
		t.Fatal(err)
	}
	return set
}

// keeping reads the app's files from testdata/kept, as roux new surface reads the app's.
func keeping(path string) ([]byte, bool) {
	content, err := os.ReadFile(filepath.Join("testdata", "kept", path))
	return content, err == nil
}

// withSurface is keeping, with the customers surface replaced by one read from testdata/kept/<file>.
func withSurface(t *testing.T, file string, edit func(string) string) func(string) ([]byte, bool) {
	t.Helper()
	content, err := os.ReadFile(filepath.Join("testdata", "kept", file))
	if err != nil {
		t.Fatal(err)
	}
	return func(path string) ([]byte, bool) {
		if strings.HasSuffix(path, "customers.surface.json") {
			return []byte(edit(string(content))), true
		}
		return keeping(path)
	}
}

func TestAPageDrawnBeforeItsBindingKeepsItsSurfaceAndIsWrittenFromIt(t *testing.T) {
	page, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: "saveCustomer", Existing: keeping})
	if err != nil {
		t.Fatal(err)
	}
	if page.Kept != "frontend/src/customers/customers.surface.json" {
		t.Errorf("kept = %q", page.Kept)
	}
	matchesGolden(t, "kept", page, []string{
		"frontend/src/customers/customers.binding.ts",
		"frontend/src/routes/_signedIn/customers/index.tsx",
		"frontend/src/routes/_signedIn/customers/-index.test.tsx",
	})
}

func TestAPageWithNoSurfaceYetIsDrawnAndKeepsNothing(t *testing.T) {
	page, err := New(customers(t), Request{Route: "/customers", Query: "customers", Existing: func(path string) ([]byte, bool) {
		if path == "app.json" {
			return keeping(path)
		}
		return nil, false
	}})
	if err != nil {
		t.Fatal(err)
	}
	if page.Kept != "" || !strings.HasSuffix(page.Files[0].Path, "customers.surface.json") {
		t.Errorf("kept %q, files %v", page.Kept, page.Files)
	}
}

func TestAKeptSurfaceThatDoesNotMatchTheContractIsRefusedNamingTheFix(t *testing.T) {
	const designer = "designer.surface.json"
	same := func(s string) string { return s }
	for _, c := range []struct {
		name, file, command string
		edit                func(string) string
		want                string
	}{
		{"a sort spelled as the field", designer, "saveCustomer", same,
			`frontend/src/customers/customers.surface.json: column "Name" sorts by "name", which is not one of the customers query's sorts (NAME, CREATED_AT): write "NAME"`},
		{"a sort the query lacks", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string { return strings.Replace(s, `"sort":"NAME"`, `"sort":"PHONE"`, 1) },
			`frontend/src/customers/customers.surface.json: column "Name" sorts by "PHONE", which is not one of the customers query's sorts (NAME, CREATED_AT): drop the column's sort`},
		{"an event that is another command", "frontend/src/customers/customers.surface.json", "addCustomer", same,
			`frontend/src/customers/customers.surface.json: the "Save customer" button sends saveCustomer, but the command is addCustomer: name the command saveCustomer in the contract (then make generate), or the event addCustomer`},
		{"an event with no command named", "frontend/src/customers/customers.surface.json", "", same,
			`frontend/src/customers/customers.surface.json: the "Save customer" button sends saveCustomer: name its command, --command saveCustomer`},
		{"a search field that sends an event", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string {
				return strings.Replace(s, `"components":[`, `"components":[{"id":"search","component":"TextField","label":"Search by name","value":{"@path":"/customersArgs/search"},"action":{"event":{"name":"searchCustomers"}}},`, 1)
			},
			`frontend/src/customers/customers.surface.json: the "Search by name" TextField sends searchCustomers, but on a list page only the add Form's Button sends an event: remove the TextField's action (a field bound to /customersArgs/... refetches the list as it changes)`},
		{"a column the row lacks", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string { return strings.Replace(s, `"field":"address"`, `"field":"street"`, 1) },
			`frontend/src/customers/customers.surface.json: column "Address" shows "street", which CustomerRow doesn't have: show one of its fields (id, name, phone, email, address, createdAt)`},
		{"a field the button doesn't send", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string {
				return strings.Replace(s, `"address":{"@path":"/draft/address"}`, `"notes":{"@path":"/draft/notes"}`, 1)
			},
			`frontend/src/customers/customers.surface.json: the "Save customer" button sends notes, which saveCustomer doesn't take: its input is name, phone, email, address`},
		{"a table bound elsewhere", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string {
				return strings.Replace(s, `"rows":{"@path":"/customers"}`, `"rows":{"@path":"/people"}`, 1)
			},
			`frontend/src/customers/customers.surface.json has no DataTable whose rows are /customers: bind the table's rows to the customers query's name`},
		{"a path the page can't fill", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string {
				return strings.Replace(s, `"title":"Customers"`, `"title":{"@path":"/title"}`, 1)
			},
			`frontend/src/customers/customers.surface.json binds /title, which new surface can't fill: a list page binds /customers, /customersArgs/..., and the paths its Form's button sends`},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: c.command, Existing: withSurface(t, c.file, c.edit)})
			if err == nil || err.Error() != c.want {
				t.Errorf("error = %v\nwant    %s", err, c.want)
			}
		})
	}
}
