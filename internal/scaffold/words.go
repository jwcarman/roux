// Package scaffold writes a page of an app from its contracts (roux new surface): a list from a
// query, a record's page from a lookup, each with its surface, binding, route and the route's test.
// What it writes is the app's own code from then on.
package scaffold

import (
	"strings"
	"unicode"
)

// partsOf splits a camelCase name into its words, keeping a run of capitals (an acronym) whole:
// "jobURL" is job, URL.
func partsOf(camel string) []string {
	runes := []rune(camel)
	var parts []string
	start := 0
	for i := 1; i < len(runes); i++ {
		upper := unicode.IsUpper(runes[i])
		lowerBefore := !unicode.IsUpper(runes[i-1])
		lowerAfter := i+1 < len(runes) && !unicode.IsUpper(runes[i+1])
		if upper && (lowerBefore || lowerAfter) {
			parts = append(parts, string(runes[start:i]))
			start = i
		}
	}
	return append(parts, string(runes[start:]))
}

// wordsOf is a name as a person reads it, capitalised once: "propertyCount" is "Property count",
// an acronym kept as it is ("jobURL" is "Job URL").
func wordsOf(camel string) string {
	parts := partsOf(camel)
	for i, p := range parts {
		if !isAcronym(p) {
			parts[i] = strings.ToLower(p)
		}
	}
	s := strings.Join(parts, " ")
	return strings.ToUpper(s[:1]) + s[1:]
}

// singularOf is what a command acts on, in lowercase words: its name less the leading verb
// ("addPriceItem" is "price item").
func singularOf(command string) string {
	parts := partsOf(command)
	if len(parts) > 1 {
		parts = parts[1:]
	}
	for i, p := range parts {
		if !isAcronym(p) {
			parts[i] = strings.ToLower(p)
		}
	}
	return strings.Join(parts, " ")
}

// upperOf is a field's name as a query's sort names it: "createdBy" is "CREATED_BY".
func upperOf(camel string) string {
	return strings.ToUpper(strings.Join(partsOf(camel), "_"))
}

// titleOf capitalises the first letter: "customer" is "Customer".
func titleOf(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func isAcronym(p string) bool {
	return len(p) > 1 && strings.ToUpper(p) == p
}
