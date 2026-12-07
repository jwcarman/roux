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
		{"a path the data block doesn't name", "frontend/src/customers/customers.surface.json", "saveCustomer",
			func(s string) string {
				return strings.Replace(s, `"title":"Customers"`, `"title":{"@path":"/title"}`, 1)
			},
			`frontend/src/customers/customers.surface.json binds /title, which its data block doesn't name: name /title there ({"local": true} for a value the page keeps, {"query": "<lookup>"} for one the server answers)`},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: c.command, Existing: withSurface(t, c.file, c.edit)})
			if err == nil || err.Error() != c.want {
				t.Errorf("error = %v\nwant    %s", err, c.want)
			}
		})
	}
}

// withData is the kept customers surface with more data keys and the components that bind them.
func withData(t *testing.T, data, components string) func(string) ([]byte, bool) {
	t.Helper()
	return withSurface(t, "frontend/src/customers/customers.surface.json", func(s string) string {
		s = strings.Replace(s, `"draft":{"sends":"saveCustomer"}}`, `"draft":{"sends":"saveCustomer"},`+data+`}`, 1)
		return strings.Replace(s, `"components":[`, `"components":[`+components+`,`, 1)
	})
}

func TestAKeptSurfaceIsBoundAsItsDataBlockSays(t *testing.T) {
	existing := withData(t,
		`"summary":{"query":"customerSummary"},"match":{"query":"customerMatch","args":{"phone":"/draft/phone","email":"/draft/email"}},"duplicate":{"local":true},"view":{"url":"view"}`,
		`{"id":"count","component":"Stat","label":"Customers","value":{"@path":"/summary/total"}},`+
			`{"id":"matched","component":"Text","text":{"@path":"/match/message"},"visible":{"@path":"/match/found"}},`+
			`{"id":"duplicateWarning","component":"Text","text":{"@path":"/duplicate/message"},"tone":"warning","visible":{"@path":"/duplicate/found"}},`+
			`{"id":"viewName","component":"Text","text":{"@path":"/view"}}`)
	page, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: "saveCustomer", Existing: existing})
	if err != nil {
		t.Fatal(err)
	}
	binding, test := string(page.Files[0].Content), string(page.Files[2].Content)
	for _, want := range []string{
		`bind<CustomersSurface>(({ d, query, local, url, command }) => ({`,
		"    summary: query(\"customerSummary\"),\n",
		"    match: query(\"customerMatch\", { phone: d.draft.phone, email: d.draft.email }),\n",
		"    duplicate: local({ found: false, message: \"\" }),\n",
		"    view: url(\"view\", \"\"),\n",
	} {
		if !strings.Contains(binding, want) {
			t.Errorf("the binding has no %q:\n%s", want, binding)
		}
	}
	for _, want := range []string{
		`http.get("/api/queries/customerSummary", () => HttpResponse.json({ total: 3 })),`,
		`http.get("/api/queries/customerMatch", () => HttpResponse.json({ found: true, message: "Example message" })),`,
	} {
		if !strings.Contains(test, want) {
			t.Errorf("the test has no %q:\n%s", want, test)
		}
	}
}

func TestAKeptSurfaceWhoseDataBlockNewSurfaceCannotFillIsRefusedNamingTheFix(t *testing.T) {
	for _, c := range []struct{ name, data, components, want string }{
		{"a lookup's arg the data block doesn't declare", `"named":{"query":"customerNamed"}`,
			`{"id":"named","component":"Text","text":{"@path":"/named/message"}}`,
			`frontend/src/customers/customers.surface.json binds /named, which the customerNamed lookup fills, and it takes nickname: declare it in the surface's data, "named": {"query": "customerNamed", "args": {"nickname": "/<path>"}}, or make nickname optional in the contract`},
		{"a route param", `"customerId":{"param":"customerId"}`,
			`{"id":"others","component":"Text","text":{"@path":"/customerId"}}`,
			`frontend/src/customers/customers.surface.json binds /customerId, the route's $customerId: a list page's route has no params; draw the record's page (roux new surface --lookup)`},
		{"another list", `"others":{"query":"customers"}`,
			`{"id":"others","component":"Text","text":{"@path":"/others/total"}}`,
			`frontend/src/customers/customers.surface.json binds /others, filled by the customers query: a list page shows its one query, at /customers; bind the table and its paths there`},
		{"another query's args", `"otherArgs":{"argsOf":"customerMatch"}`,
			`{"id":"others","component":"TextField","label":"Other","value":{"@path":"/otherArgs/phone"}}`,
			`frontend/src/customers/customers.surface.json binds /otherArgs, the args of customerMatch: a list page's args are its query's, under /customersArgs`},
		{"a draft", `"record":{"draft":"customers"}`,
			`{"id":"others","component":"TextField","label":"Other","value":{"@path":"/record/name"}}`,
			`frontend/src/customers/customers.surface.json binds /record, a draft of customers: a list page has no record to edit; edit it on the record's page (roux new surface --lookup)`},
		{"a form no command is named for", `"other":{"sends":"addCustomer"}`,
			`{"id":"others","component":"TextField","label":"Other","value":{"@path":"/other/name"}}`,
			`frontend/src/customers/customers.surface.json binds /other, which addCustomer's form sends: a list page sends one command, its add form's (--command)`},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: "saveCustomer", Existing: withData(t, c.data, c.components)})
			if err == nil || err.Error() != c.want {
				t.Errorf("error = %v\nwant    %s", err, c.want)
			}
		})
	}
}

func TestAValueThePageKeepsStartsEmptyByWhatBindsIt(t *testing.T) {
	tree := map[string]any{}
	setLeaf(tree, []string{"found"}, startOf("Text", "visible"))
	setLeaf(tree, []string{"agreed"}, startOf("CheckBox", "value"))
	setLeaf(tree, []string{"limits", "most"}, startOf("Slider", "value"))
	setLeaf(tree, []string{"limits", "note"}, startOf("TextField", "value"))
	setLeaf(tree, []string{"limits"}, startOf("Text", "text"))
	want := `local({ agreed: false, found: false, limits: { most: 0, note: "" } })`
	if got := (dataKey{local: tree}).source(); got != want {
		t.Errorf("source = %s\nwant     %s", got, want)
	}
	if got := (dataKey{local: map[string]any{}, whole: ""}).source(); got != `local("")` {
		t.Errorf("a key bound whole = %s", got)
	}
	if got := (dataKey{local: map[string]any{}}).source(); got != "local({})" {
		t.Errorf("a key nothing binds under = %s", got)
	}
}

func TestALookupIsAnsweredInTheTestAsItsResultIs(t *testing.T) {
	f := customers(t).Features[0]
	for _, c := range []struct {
		result contract.TypeRef
		want   string
	}{
		{contract.TypeRef{Kind: contract.Named, Name: "CustomerSummary", List: true}, "[]"},
		{contract.TypeRef{Kind: contract.Integer}, "3"},
	} {
		if got := exampleResult(f, c.result); got != c.want {
			t.Errorf("exampleResult(%v) = %s, want %s", c.result, got, c.want)
		}
	}
}

func TestAKeptSurfaceBindingALookupTheContractLacksIsRefused(t *testing.T) {
	_, err := New(customers(t), Request{Route: "/customers", Query: "customers", Command: "saveCustomer",
		Existing: withData(t, `"stats":{"query":"customerStats"}`, `{"id":"stats","component":"Text","text":{"@path":"/stats/total"}}`)})
	want := "frontend/src/customers/customers.surface.json binds /stats: no lookup named customerStats: the lookups are customerMatch, customerNamed, customerSummary"
	if err == nil || err.Error() != want {
		t.Errorf("error = %v\nwant    %s", err, want)
	}
}
