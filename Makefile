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

# Gremlins, the Go mutation tester, fetched and checked the same way, from the release's
# checksums.txt: raise the version and the four sums together.
GREMLINS_VERSION := v0.7.0
GREMLINS_SHA256_darwin_amd64 := ef057b4e62c05ce3c3deebb9568506de18d5139057f6732ed749613110f9a8c6
GREMLINS_SHA256_darwin_arm64 := 38b70286ad1c6aa7eaeac71c3c874f989bced701bc5258b2ee5a9e8779e43a5a
GREMLINS_SHA256_linux_amd64 := fea655ddc0719109637698dae8bdca4b7d286e6d3975d7db8666fac2a2664686
GREMLINS_SHA256_linux_arm64 := 4aa8b314bee05faba5eabd237d4f2989e3da168a4f1d21f479b01c9fea7df169
GREMLINS := $(GOBIN_DIR)/gremlins-$(GREMLINS_VERSION)

# What make mutate mutates: the lines changed since this ref (the last release's tag before HEAD).
# MUTATE_SINCE= mutates the whole module.
MUTATE_SINCE ?= $(shell git describe --tags --abbrev=0 HEAD^ 2>/dev/null)

.PHONY: check fmt vet lint test docs mutate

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

mutate: $(GREMLINS) ## every mutant of the lines changed since MUTATE_SINCE killed by a test (local only; needs Docker)
	scripts/mutate.sh $(GREMLINS) "$(MUTATE_SINCE)"

# Downloaded beside where it goes and checked there; only a release whose SHA-256 matches is moved
# into place. The download is removed either way.
$(GREMLINS):
	@want='$(GREMLINS_SHA256_$(GOLANGCI_LINT_PLATFORM))'; \
	if [ -z "$$want" ]; then \
		echo "make mutate: no Gremlins SHA-256 for $(GOLANGCI_LINT_PLATFORM): add GREMLINS_SHA256_$(GOLANGCI_LINT_PLATFORM) to the Makefile, from the release's checksums.txt" >&2; \
		exit 1; \
	fi; \
	mkdir -p "$(GOBIN_DIR)"; \
	trap 'rm -f "$@.tar.gz" "$@.partial"' EXIT; \
	echo "make mutate: downloading Gremlins $(GREMLINS_VERSION)" >&2; \
	url="https://github.com/go-gremlins/gremlins/releases/download/$(GREMLINS_VERSION)/gremlins_$(GREMLINS_VERSION:v%=%)_$(GOLANGCI_LINT_PLATFORM).tar.gz"; \
	curl -fsSL -o "$@.tar.gz" "$$url" \
		|| { echo "make mutate: could not download $$url: check the network (or a proxy), then run make mutate again" >&2; exit 1; }; \
	got="$$( (sha256sum "$@.tar.gz" 2>/dev/null || shasum -a 256 "$@.tar.gz") | cut -d' ' -f1)"; \
	if [ "$$got" != "$$want" ]; then \
		echo "make mutate: the Gremlins download's SHA-256 is $$got, not the Makefile's $$want: nothing was installed" >&2; \
		exit 1; \
	fi; \
	tar -xzOf "$@.tar.gz" gremlins > "$@.partial" && chmod +x "$@.partial" && mv "$@.partial" $@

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
