package contract

import (
	"bytes"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

// generated is the name of each package's generated Go.
const generated = "contract.gen.go"

// Files is everything the contracts under root generate, by path relative to root: each feature's
// contract.gen.go and, when root has a front end (frontend/src), its contract.gen.ts and
// permissions.gen.ts.
func Files(root string) (map[string][]byte, error) {
	set, err := Load(root)
	if err != nil {
		return nil, err
	}
	out := map[string][]byte{}
	for _, f := range set.Features {
		code, err := GoFile(f)
		if err != nil {
			return nil, err
		}
		out[filepath.ToSlash(filepath.Join(f.Dir, generated))] = code
	}
	if info, err := os.Stat(filepath.Join(root, "frontend", "src")); err == nil && info.IsDir() {
		ts, err := TypeScriptFile(set)
		if err != nil {
			return nil, err
		}
		out["frontend/src/contract.gen.ts"] = ts
		out["frontend/src/permissions.gen.ts"] = PermissionsFile(set)
	}
	return out, nil
}

// orphans are the contract.gen.go files under root with no contract beside them.
func orphans(root string, files map[string][]byte) ([]string, error) {
	var out []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != root && (slices.Contains(skipped, d.Name()) || otherModule(path)) {
			return filepath.SkipDir
		}
		if d.IsDir() || d.Name() != generated {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if _, ok := files[filepath.ToSlash(rel)]; !ok {
			out = append(out, filepath.ToSlash(rel))
		}
		return nil
	})
	return out, err
}

// Stale says what is out of date under root, one line per file, sorted: a generated file that
// differs from what its contracts make, is missing, or has no contract any more.
func Stale(root string) ([]string, error) {
	files, err := Files(root)
	if err != nil {
		return nil, err
	}
	var out []string
	for path, want := range files {
		got, err := os.ReadFile(filepath.Join(root, path))
		switch {
		case os.IsNotExist(err):
			out = append(out, path+" is missing")
		case err != nil:
			return nil, err
		case !bytes.Equal(got, want):
			out = append(out, path+" is not what its contracts make")
		}
	}
	gone, err := orphans(root, files)
	if err != nil {
		return nil, err
	}
	for _, path := range gone {
		out = append(out, path+" has no contract beside it any more")
	}
	sort.Strings(out)
	return out, nil
}

// Write brings every generated file under root up to date and removes those whose contract is
// gone. It returns the paths it wrote or removed, sorted.
func Write(root string) ([]string, error) {
	files, err := Files(root)
	if err != nil {
		return nil, err
	}
	var changed []string
	for path, want := range files {
		full := filepath.Join(root, path)
		if got, err := os.ReadFile(full); err == nil && bytes.Equal(got, want) {
			continue
		}
		if err := os.WriteFile(full, want, 0o600); err != nil {
			return nil, fmt.Errorf("contract: writing %s: %w", path, err)
		}
		changed = append(changed, path)
	}
	gone, err := orphans(root, files)
	if err != nil {
		return nil, err
	}
	for _, path := range gone {
		if err := os.Remove(filepath.Join(root, path)); err != nil {
			return nil, err
		}
		changed = append(changed, path)
	}
	sort.Strings(changed)
	return changed, nil
}

// ModuleRoot is the directory of the go.mod at or above dir.
func ModuleRoot(dir string) (string, error) {
	for d := dir; ; d = filepath.Dir(d) {
		if _, err := os.Stat(filepath.Join(d, "go.mod")); err == nil {
			return d, nil
		}
		if filepath.Dir(d) == d {
			return "", fmt.Errorf("contract: no go.mod at or above %s: run roux generate inside the app's module", dir)
		}
	}
}

// staleMessage is what a stale line asks for.
func staleMessage(lines []string) string {
	return strings.Join(lines, "\n") + "\nrun make generate (go tool roux generate) and commit what it writes"
}

// StaleMessage is Stale's lines with what to do about them, or "" when nothing is stale.
func StaleMessage(root string) (string, error) {
	lines, err := Stale(root)
	if err != nil || len(lines) == 0 {
		return "", err
	}
	return staleMessage(lines), nil
}
