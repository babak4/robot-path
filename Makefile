.DEFAULT_GOAL := help
.PHONY: help run play build check e2e verify format

DEPS := node_modules/.package-lock.json
OPEN := $(if $(filter Darwin,$(shell uname)),open,xdg-open)

help: ## List these targets
	@awk -F ':.*## ' '/^[a-z0-9]+:.*## / { printf "  make %-8s %s\n", $$1, $$2 }' $(firstword $(MAKEFILE_LIST))

run: $(DEPS) ## Start the game locally
	npm run dev

play: build ## Build the game and open it in your browser
	$(OPEN) dist/index.html

build: $(DEPS) ## Build dist/index.html
	npm run build

check: $(DEPS) ## Check types, linting, unit tests and build
	npm run check

e2e: $(DEPS) ## Build, then run the browser tests
	npm run test:e2e

verify: $(DEPS) ## Compare every sample with rustc
	npm run verify:rust

format: $(DEPS) ## Fix formatting
	npm run format

$(DEPS): package.json package-lock.json
	npm ci
	touch $@
