package problem

import "unicode/utf8"

// TextLength is the message for trimmed text whose length, in characters (Unicode code points, as the browser
// counts them), is outside least to most: MustBeBetween(least, most), or "" when it fits. The code roux generates
// from a contract's limits calls it; contracts/limits.json is what it and the browser's rules are tested against.
func TextLength(s string, least, most int) string {
	if n := utf8.RuneCountInString(s); n < least || n > most {
		return MustBeBetween(least, most)
	}
	return ""
}

// Range is the message for a number, or a list's length, outside its limits: MustBeAtLeast(*least) under,
// MustBeAtMost(*most) over, or "" when it fits. A nil limit is none. The code roux generates from a contract's
// limits calls it.
func Range(n float64, least, most *int64) string {
	switch {
	case least != nil && n < float64(*least):
		return MustBeAtLeast(*least)
	case most != nil && n > float64(*most):
		return MustBeAtMost(*most)
	}
	return ""
}
