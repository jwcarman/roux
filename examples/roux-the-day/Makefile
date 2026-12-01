# Everyday targets. `make check` runs the Go checks, fastest first, stopping at the first
# failure; `make build` makes the release binary: one file, with the front end inside.

# golangci-lint, exactly this version, downloaded the first time `make lint` needs it, so the lint
# never depends on what a machine has installed. It is fetched once per machine, not per app: into
# Go's bin directory, named for its version, where every app on the machine finds it. The release is
# checked against its SHA-256 below, from the release's golangci-lint-<version>-checksums.txt: raise
# the version and the four sums together.
GOLANGCI_LINT_VERSION := v2.15.0
GOLANGCI_LINT_SHA256_darwin_amd64 := 767b899a28285e88ded2823d5dcc4bc5ef681173eb2d80f029a7b17ee4ece3b8
GOLANGCI_LINT_SHA256_darwin_arm64 := d1e409481a8ca846c4bc97e781eb5cb1bd5c23353a0b3977a1cbda1b1b6447d5
GOLANGCI_LINT_SHA256_linux_amd64 := 9b7fe6a6bf6334b98decf8d86b11415ea7889afdabdd1959fdce23af2a9ebcea
GOLANGCI_LINT_SHA256_linux_arm64 := b4d8f17068b35ee6060cc2f69a16fb48740d706fbba81661c318649c114a6998
GOLANGCI_LINT_PLATFORM := $(shell go env GOOS)_$(shell go env GOARCH)
GOBIN_DIR := $(or $(shell go env GOBIN),$(shell go env GOPATH)/bin)
GOLANGCI_LINT := $(GOBIN_DIR)/golangci-lint-$(GOLANGCI_LINT_VERSION)

.PHONY: check verify services dev db-reset up down e2e generate fmt lint build web build-dev image test vet clean

check: fmt vet lint test

# make verify is every check an app has, fastest first, stopping at the first failure, so a slip
# shows in seconds: the static checks, then the tests, then the release build, then the slowest and
# most brittle, the Playwright suite. Its exit status alone says whether the app is good. It starts
# nothing (see make services). It does no work twice: the front end installs when its lock changed
# and builds when a source did.
verify: ## every check, fastest first: static checks, the tests, the release build, the Playwright suite
	@echo "verify: static checks"
	$(MAKE) --no-print-directory fmt vet lint frontend/node_modules/.package-lock.json
	cd frontend && npm run format:check && npm run lint && npm run typecheck
	@echo "verify: tests"
	$(MAKE) --no-print-directory test
	cd frontend && npm run coverage
	@echo "verify: the release build"
	$(MAKE) --no-print-directory build
	@echo "verify: the Playwright suite"
	e2e/run.sh

# Postgres and Mailpit, on this machine, for make dev, make e2e and make verify. Elsewhere, give
# their addresses instead: DATABASE_URL, SMTP_ADDR and E2E_MAILPIT_URL (TEST_DATABASE_URL for make test).
services: ## Postgres and Mailpit on this machine (http://localhost:8025): make e2e and make verify need them, or their addresses
	docker compose up -d --wait postgres mailpit

# make dev is the working loop: Postgres and Mailpit, then the server under air (rebuilt when a Go file
# changes) and Vite (the pages, reloaded as you edit) together, at http://localhost:5173
# (scripts/dev.sh). Its settings are for this machine, and each gives way to the environment:
# OWNER_EMAIL=you@... make dev signs you in as yourself. A deployment makes its own CODE_SECRET
# (openssl rand -base64 32).
dev: services frontend/node_modules/.package-lock.json ## the live loop at http://localhost:5173: Postgres and Mailpit (http://localhost:8025), the server rebuilt when Go changes, Vite
	scripts/dev.sh

# An edited migration is refused on a database that applied the old one (pgdb's error names this target). Where
# the data may go, as in development, the fix is a fresh database; elsewhere, a new migration.
db-reset: ## start the dev database (app, on the local Postgres) over: its data goes, and make dev migrates it afresh
	docker compose up -d --wait postgres
	docker compose exec -T postgres psql -U app -d postgres -v ON_ERROR_STOP=1 \
		-c 'drop database if exists app with (force)' -c 'create database app owner app'

up: ## the app in Docker at http://localhost:8080, as a deployment runs it: the image built, Postgres and Mailpit beside it
	docker compose --profile app up -d --build --wait
	@echo "Up at http://localhost:8080: sign in as $${OWNER_EMAIL:-owner@example.com}, the link is in Mailpit, http://localhost:8025. make down stops it."

down: ## stop everything docker compose started; the database keeps its data
	docker compose --profile app --profile oidc --profile otel stop

e2e: ## the Playwright suite against a fresh copy of the app on port 8099 (its own database; make services first); ARGS go to Playwright
	e2e/run.sh $(ARGS)

generate: ## write the code the contract files make (*.contract.json): each feature's contract.gen.go, the front end's contract.gen.ts and permissions.gen.ts
	go tool roux generate

fmt:
	@out="$$(gofmt -l $$(go list -f '{{.Dir}}' ./...))"; if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi

lint: $(GOLANGCI_LINT)
	$(GOLANGCI_LINT) run ./...

# Fetched into a directory of its own and checked there; only a release whose SHA-256 matches is
# moved into place, so a failed or tampered download leaves nothing behind.
$(GOLANGCI_LINT):
	@want='$(GOLANGCI_LINT_SHA256_$(GOLANGCI_LINT_PLATFORM))'; \
	if [ -z "$$want" ]; then \
		echo "make lint: no golangci-lint SHA-256 for $(GOLANGCI_LINT_PLATFORM): add GOLANGCI_LINT_SHA256_$(GOLANGCI_LINT_PLATFORM) to the Makefile, from the release's checksums.txt" >&2; \
		exit 1; \
	fi; \
	name="golangci-lint-$(GOLANGCI_LINT_VERSION:v%=%)-$(subst _,-,$(GOLANGCI_LINT_PLATFORM))"; \
	tmp="$$(mktemp -d)"; trap 'rm -rf "$$tmp"' EXIT; \
	echo "make lint: downloading golangci-lint $(GOLANGCI_LINT_VERSION)" >&2; \
	url="https://github.com/golangci/golangci-lint/releases/download/$(GOLANGCI_LINT_VERSION)/$$name.tar.gz"; \
	curl -fsSL -o "$$tmp/lint.tar.gz" "$$url" \
		|| { echo "make lint: could not download $$url: check the network (or a proxy), then run make lint again" >&2; exit 1; }; \
	got="$$( (sha256sum "$$tmp/lint.tar.gz" 2>/dev/null || shasum -a 256 "$$tmp/lint.tar.gz") | cut -d' ' -f1)"; \
	if [ "$$got" != "$$want" ]; then \
		echo "make lint: the golangci-lint download's SHA-256 is $$got, not the Makefile's $$want: nothing was installed" >&2; \
		exit 1; \
	fi; \
	tar -xzf "$$tmp/lint.tar.gz" -C "$$tmp" "$$name/golangci-lint" \
		&& mkdir -p "$(GOBIN_DIR)" && mv "$$tmp/$$name/golangci-lint" $@

build: frontend/dist/index.html ## one self-contained binary (bin/roux-the-day): front end embedded, stripped
	go build -tags embedweb -ldflags='-s -w' -trimpath -o bin/roux-the-day ./cmd/server

# The front end's build, remade whenever anything it is built from is newer than it, so make e2e
# never serves a stale one; its dependencies are installed again when the lock changes.
# Tests and the generated route tree are not inputs (the router plugin rewrites the tree as it builds).
FRONTEND_INPUTS := $(shell find frontend/src frontend/public -type f ! -name '*.test.ts' ! -name '*.test.tsx' ! -name routeTree.gen.ts 2>/dev/null) \
	frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/node_modules/.package-lock.json \
	$(shell find -L frontend/node_modules/@jwcarman/roux-web/dist -type f 2>/dev/null)
# roux-web is linked from this repository (file:../../../web/roux-web), so its build is an input too: a rebuilt
# roux-web rebuilds the front end, and make e2e never tests a stale one.

frontend/node_modules/.package-lock.json: frontend/package-lock.json
	cd frontend && npm ci

frontend/dist/index.html: $(FRONTEND_INPUTS)
	cd frontend && npm run build

web: ## build the front end into frontend/dist
	cd frontend && npm ci && npm run build

build-dev: ## the server alone (bin/roux-the-day-dev); serves FRONTEND_DIR or a stand-in page; needs no Node
	go build -o bin/roux-the-day-dev ./cmd/server

image: ## the container image (Dockerfile): roux-the-day, from a clean build of the front end and server
	docker build -t roux-the-day .

test: ## the Go tests; database tests use TEST_DATABASE_URL, or a Postgres container each (Docker)
	go test -coverpkg=./... -coverprofile=coverage.out ./...

vet:
	go vet ./...

clean:
	rm -rf bin frontend/dist
