#!/usr/bin/env bash
# Proves the skill's recipe (plugins/roux/skills/roux/references/feature.md, then the list tests of
# references/lists.md and the pages of references/surfaces.md, added to the same feature): builds its `labels` feature (a migration, a domain
# service, its contract file and handlers, a surface and its binding) into a fresh copy of template/
# and runs that app's checks: gofmt, the recipe's make generate, go vet, golangci-lint, the Go tests
# (rouxtest.Generated among them), and the front end's format check, surface types check, tests with their 100% coverage gate,
# build and lint.
#
# The recipe marks each code block it means literally:
#   <!-- file: <path> -->     the block is that whole file, relative to the app's root;
#   <!-- fragment: <name> --> a piece of an existing file, put in place here by name (app-json-role
#                             and app-json-nav replace app.json's role or sidebar entry of the same
#                             id or to, or add it);
#   <!-- run: <dir> -->       commands the recipe has the agent run in <dir> (relative to the app's
#                             root);
#   <!-- output: <dir> <command> --> the block is exactly what <command> prints in <dir>; a
#                             difference fails, printing it.
# Every block is applied in the recipe's order, as an agent would, once the front end is installed.
# The copy lives at recipe-app/ (one level down, like template/) so the template's relative links
# to roux (go.mod's replace) and to roux-web (frontend/package.json) still resolve.
#
# Usage: check-recipe.sh   (from anywhere; needs Go, Node, npm's registry or its cache, and
#                           PostgreSQL through TEST_DATABASE_URL or Docker, whose test containers
#                           take free ports; builds roux-web first, so it tests this checkout's roux)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
recipes=("$root/plugins/roux/skills/roux/references/feature.md" "$root/plugins/roux/skills/roux/references/lists.md" "$root/plugins/roux/skills/roux/references/surfaces.md")
app="$root/recipe-app"

cd "$root"
echo "check-recipe: building roux-web" >&2
(cd web && npm ci --ignore-scripts --no-audit --no-fund >/dev/null && npm run -s build -w @jwcarman/roux-web >/dev/null)

rm -rf "$app"
mkdir -p "$app"
(cd template && tar --exclude=./bin --exclude=./frontend/node_modules --exclude=./frontend/dist \
  --exclude=./frontend/coverage --exclude=./coverage.out -cf - .) | (cd "$app" && tar -xf -)

# Applies the recipe's marked blocks to the app in order: writes each file and fragment, runs each
# command in its directory.
read -r -d '' recipe <<'PY' || true
import difflib, json, re, subprocess, sys
from pathlib import Path

app = Path(sys.argv[1])
recipe = "\n".join(Path(name).read_text() for name in sys.argv[2:])  # in order: lists.md and surfaces.md build on feature.md
blocks = re.findall(r"<!-- (file|fragment|run|output): (\S+|\S+ [^\n]+?) -->\n( *)```\w*\n(.*?)\n\3```", recipe, re.S)
if not blocks:
    sys.exit("check-recipe: no marked blocks in the recipe")

def dedent(indent, body):
    return "\n".join(line[len(indent):] if line.startswith(indent) else line for line in body.split("\n")) + "\n"

def replace_once(path, old, new):
    source = path.read_text()
    if source.count(old) != 1:
        sys.exit(f"check-recipe: {path.name} does not hold exactly one {old!r}")
    path.write_text(source.replace(old, new))

def insert_before(path, anchor, text):
    source = path.read_text()
    at = source.rindex(anchor)
    path.write_text(source[:at] + text + source[at:])

def insert_after(path, anchor, text):
    source = path.read_text()
    at = source.index(anchor) + len(anchor)
    path.write_text(source[:at] + text + source[at:])

def put_in_app_json(key, match, entry):
    # The entry in place of the one whose `match` is the same, else at the end.
    path = app / "app.json"
    data = json.loads(path.read_text())
    entries = data[key]
    at = next((i for i, e in enumerate(entries) if e[match] == entry[match]), None)
    if at is None:
        entries.append(entry)
    else:
        entries[at] = entry
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")

modules = app / "cmd/server/modules.go"
written = 0
for kind, target, indent, body in blocks:
    body = dedent(indent, body)
    if kind == "output":
        where, command = target.split(" ", 1)
        printed = subprocess.run(["bash", "-c", command], cwd=app / where, capture_output=True, text=True).stdout
        if printed != body:
            diff = difflib.unified_diff(body.splitlines(True), printed.splitlines(True), "the recipe", command)
            sys.exit(f"check-recipe: {command} prints otherwise than the recipe shows:\n" + "".join(diff))
        continue
    if kind == "run":
        print(f"check-recipe: running the recipe's commands in {target}", file=sys.stderr)
        subprocess.run(["bash", "-euo", "pipefail", "-c", body], cwd=app / target, check=True)
        continue
    written += 1
    if kind == "file":
        path = app / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)
    elif target == "modules-import":
        # Each line beside the file's other imports; gofmt sorts them.
        insert_after(modules, "import (\n", "".join("\t" + line.strip() + "\n" for line in body.strip().split("\n")))
    elif target == "modules-append":
        replace_once(modules, "mods = append(mods, email, texts, members, cqrs.Module{})", body.strip())
    elif target == "app-json-role":
        put_in_app_json("roles", "id", json.loads(body))
    elif target == "app-json-nav":
        put_in_app_json("nav", "to", json.loads(body))
    else:
        sys.exit(f"check-recipe: unknown fragment {target}")
print(f"check-recipe: wrote {written} blocks", file=sys.stderr)
PY

# The front end is installed as create-roux-app leaves it, before the recipe's commands use its bins.
(cd "$app/frontend" && npm ci --ignore-scripts --no-audit --no-fund >/dev/null \
  && npm ci --ignore-scripts --no-audit --no-fund --prefix lint-tools >/dev/null)
python3 -c "$recipe" "$app" "${recipes[@]}"

cd "$app"
echo "check-recipe: checking the app with the recipes' feature" >&2
gofmt -w $(go list -f '{{.Dir}}' ./...)
make fmt vet lint
make test
(cd frontend && npm run format:check && npm run surfaces:check \
  && npm run coverage && npm run build && npm run lint)
echo "check-recipe: ok, the recipes' feature builds and passes its checks" >&2
