# The checks, fastest first; the first failure stops the run.
# Database tests use TEST_DATABASE_URL when set, otherwise one Postgres container the run shares (needs Docker).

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

.PHONY: check fmt vet lint test docs

check: fmt vet lint test

fmt: ## only the module's packages: gofmt alone would walk into node_modules
	@out="$$(gofmt -l $$(go list -f '{{.Dir}}' ./...))"; if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi

vet:
	go vet ./...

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

test: ## writes coverage.out (SonarCloud reads it); a package is covered by any test that runs it
	go test -coverpkg=./... -coverprofile=coverage.out ./...

# The docs site, built as CI's docs workflow builds it: the pinned, hash-checked requirements in a
# virtualenv of their own, then `mkdocs build --strict`, which fails on a broken link. The virtualenv
# is rebuilt when docs/requirements.txt changes. PYTHON is the interpreter that makes it (CI uses 3.13).
PYTHON ?= python3

docs: .venv-docs/.installed ## builds the docs site into site/; a broken link fails it, as in CI
	.venv-docs/bin/mkdocs build --strict

.venv-docs/.installed: docs/requirements.txt
	rm -rf .venv-docs
	$(PYTHON) -m venv .venv-docs
	.venv-docs/bin/pip install --require-hashes --only-binary ':all:' -r docs/requirements.txt
	touch $@
