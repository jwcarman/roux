package contract

import "strings"

// Problem is one thing wrong with the contracts: the contract file it is in, and what is wrong,
// saying what to do.
type Problem struct {
	File    string
	Message string
}

// Problems is everything wrong with the contracts, as one error: go tool roux generate prints it,
// go tool roux check reports each as a finding.
type Problems []Problem

func (p Problems) Error() string {
	lines := make([]string, len(p))
	for i, problem := range p {
		lines[i] = problem.File + ": " + problem.Message
	}
	return "contract: " + strings.Join(lines, "\n")
}
