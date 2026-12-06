#!/usr/bin/env bash
#
# The Playwright suite against the app as it is now: `make e2e`. cmd/e2eservices makes the database
# plumbing_e2e afresh on the Postgres server DATABASE_URL names; then the server is built and
# started on port 8099, its emails and texts kept in the inbox, and the suite runs there. `make dev`'s server and data are left alone. It starts nothing: each setting comes as
# the app's do (a variable set, then a service binding, then .env), else `make services`' Postgres
# on this machine. Arguments go to Playwright: `make e2e ARGS="tests/user.spec.ts"`.

set -euo pipefail

cd "$(dirname "$0")/.."
PORT=8099
URL="http://localhost:$PORT"
SUPERADMIN_EMAIL=owner@example.test
SUPERADMIN_NAME="Olive Owner"

# E2E_DATABASE_URL; the assignment fails, and so this script, when it cannot be had.
services="$(go run ./cmd/e2eservices)"
eval "$services"
make --no-print-directory frontend/dist/index.html
go build -o bin/e2e-server ./cmd/server
# The suite's packages install when its lock changed (npm ci writes node_modules/.package-lock.json).
if [[ ! e2e/node_modules/.package-lock.json -nt e2e/package-lock.json ]]; then
  (cd e2e && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
fi
(cd e2e && node_modules/.bin/playwright install chromium >/dev/null)

CODE_SECRET=e2e-only-code-secret-not-for-anything-else \
  DATABASE_URL="$E2E_DATABASE_URL" MAIL_PROVIDER=inbox SMS_PROVIDER=inbox \
  SUPERADMIN_EMAIL="$SUPERADMIN_EMAIL" SUPERADMIN_NAME="$SUPERADMIN_NAME" \
  ADDR=":$PORT" PUBLIC_URL="$URL" EMAIL_RESEND_INTERVAL=1s ORG_TIME_ZONE=America/New_York ORG_CURRENCY=USD TAX_RATE=7.25 \
  FRONTEND_DIR=frontend/dist LOG_FORMAT=text \
  bin/e2e-server >bin/e2e-server.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

for _ in $(seq 1 60); do
  if curl -fs "$URL/api/roux/readyz" >/dev/null; then
    break
  fi
  if ! kill -0 "$server" 2>/dev/null; then
    echo "error: the server stopped while starting; its log, bin/e2e-server.log:" >&2
    cat bin/e2e-server.log >&2
    exit 1
  fi
  sleep 1
done
curl -fs "$URL/api/roux/readyz" >/dev/null || { echo "error: the server was not ready at $URL within 60s (bin/e2e-server.log)" >&2; exit 1; }

cd e2e
E2E_BASE_URL="$URL" E2E_SUPERADMIN_EMAIL="$SUPERADMIN_EMAIL" E2E_SUPERADMIN_NAME="$SUPERADMIN_NAME" node_modules/.bin/playwright test "$@"
