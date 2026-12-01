package scaffold

import "testing"

func TestWordsOfNames(t *testing.T) {
	for camel, want := range map[string]string{
		"propertyCount": "Property count",
		"priceItems":    "Price items",
		"jobURL":        "Job URL",
		"name":          "Name",
	} {
		if got := wordsOf(camel); got != want {
			t.Errorf("wordsOf(%q) = %q, want %q", camel, got, want)
		}
	}
	for command, want := range map[string]string{
		"addPriceItem": "price item",
		"editCustomer": "customer",
	} {
		if got := singularOf(command); got != want {
			t.Errorf("singularOf(%q) = %q, want %q", command, got, want)
		}
	}
	for camel, want := range map[string]string{"createdBy": "CREATED_BY", "name": "NAME", "jobURL": "JOB_URL"} {
		if got := upperOf(camel); got != want {
			t.Errorf("upperOf(%q) = %q, want %q", camel, got, want)
		}
	}
}
