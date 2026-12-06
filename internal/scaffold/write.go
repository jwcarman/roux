package scaffold

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Formatter formats files of the front end: frontend is its directory, files are relative to it.
type Formatter func(frontend string, files []string) error

// Write writes the page's files under root and formats them, and app.json with the page's sidebar
// entry. It refuses, writing nothing, when any of the page's files exists: what it writes is the
// app's own code, never overwritten.
func Write(root string, page Page, format Formatter) error {
	var existing []string
	for _, f := range page.Files {
		if _, err := os.Stat(filepath.Join(root, f.Path)); err == nil {
			existing = append(existing, f.Path+" already exists: roux new surface writes a page's binding, route and test once; edit them (a surface that exists is kept, and the rest written from it)")
		}
	}
	if len(existing) > 0 {
		return errors.New(strings.Join(existing, "\n"))
	}
	var written []string
	for _, f := range page.Files {
		full := filepath.Join(root, f.Path)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			return err
		}
		if err := os.WriteFile(full, f.Content, 0o600); err != nil {
			return err
		}
		written = append(written, strings.TrimPrefix(f.Path, "frontend/"))
	}
	if page.AppJSON != nil {
		if err := os.WriteFile(filepath.Join(root, "app.json"), page.AppJSON, 0o600); err != nil {
			return err
		}
	}
	if err := format(filepath.Join(root, "frontend"), written); err != nil {
		return fmt.Errorf("the page is written, but formatting it failed (run npm run format in frontend): %w", err)
	}
	return nil
}

// Prettier formats the files with the app's own prettier, as npm run format does, installing the
// app's lint tools first when they aren't (the template's preformat script).
func Prettier(frontend string, files []string) error {
	steps := [][]string{
		{"npm", "run", "-s", "preformat"},
		append([]string{filepath.Join("lint-tools", "node_modules", ".bin", "prettier"), "--write", "--log-level", "warn"}, files...),
	}
	for _, step := range steps {
		cmd := exec.Command(step[0], step[1:]...)
		cmd.Dir = frontend
		if out, err := cmd.CombinedOutput(); err != nil {
			return fmt.Errorf("%s: %w: %s", strings.Join(step[:2], " "), err, strings.TrimSpace(string(out)))
		}
	}
	return nil
}
