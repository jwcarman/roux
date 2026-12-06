#!/usr/bin/env bash
#
# Mutation testing of roux's Go: Gremlins changes the code one mutant at a time and runs the tests;
# every mutant must be killed (a test fails), or the run fails naming the ones that lived.
#
# Usage: scripts/mutate.sh GREMLINS [SINCE]
#
# SINCE is a git ref: only the lines changed since it are mutated (before a release, the last
# release's tag). Empty, the whole module is mutated, which takes a long while.
#
# Gremlins runs `go test` once per mutant. Without TEST_DATABASE_URL each run would start a Postgres
# container of its own, so one is started here, on a port Docker chooses, and every run shares it.
# Set TEST_DATABASE_URL yourself to use another server (never a dev database: tests make and drop
# databases on it).

set -euo pipefail

GREMLINS="$1"
SINCE="${2:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="$(sed -n 's/^const Image = "\(.*\)"$/\1/p' "$ROOT/pgtest/pgtest.go")"

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  name="roux-mutate-$$"
  trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
  docker run -d --rm --name "$name" -e POSTGRES_USER=roux -e POSTGRES_PASSWORD=roux -e POSTGRES_DB=roux_test \
    -p 127.0.0.1::5432 "$IMAGE" -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=500 >/dev/null \
    || { echo "mutate: could not start $IMAGE: start Docker, or set TEST_DATABASE_URL" >&2; exit 1; }
  port="$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')"
  for _ in $(seq 1 60); do
    docker exec "$name" pg_isready -U roux -d roux_test >/dev/null 2>&1 && break
    sleep 1
  done
  export TEST_DATABASE_URL="postgres://roux:roux@127.0.0.1:$port/roux_test?sslmode=disable"
fi

args=(unleash --threshold-efficacy 100 --timeout-coefficient 10 --workers "${MUTATE_WORKERS:-6}" --output-statuses lctkv)
if [[ -n "$SINCE" ]]; then
  args+=(--diff "$SINCE")
fi
cd "$ROOT"
"$GREMLINS" "${args[@]}"
