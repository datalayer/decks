# Copyright (c) 2022-2026 Datalayer, Inc.
#
# Datalayer License

SHELL=/bin/bash
.DEFAULT_GOAL := help

help: ## display this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-18s\033[0m %s\n", $$1, $$2}'

clean: ## remove build outputs
	npm run clean; rm -rf app/dist share/datalayer/reactor style src/decksCss.ts

build-lib: ## build the TypeScript package into lib/
	npm run build:lib

build-app: build-lib ## build the interface into share/ (what the wheel carries)
	npm run app:build

build-extension: build-lib ## build the Module Federation container into share/ (what other hosts load)
	npm run extension:build

build-view: ## build what draws a deck in a conversation (`deck_show`), which the server needs to start its tools
	npm run build:view

build: build-lib build-app build-extension build-view ## build everything the wheel carries

wheel: build ## build the wheel, JavaScript included
	python -m build --wheel

.PHONY: bump bump-patch bump-minor bump-major

bump: ## bump the version in __version__.py and every package.json, asking which part
	python dev/bump_version.py

bump-patch: ## bump the patch version (1.0.3 -> 1.0.4)
	python dev/bump_version.py patch

bump-minor: ## bump the minor version (1.0.3 -> 1.1.0)
	python dev/bump_version.py minor

bump-major: ## bump the major version (1.0.3 -> 2.0.0)
	python dev/bump_version.py major

typecheck: ## type-check the package against the reactor source
	npm run typecheck

test: ## run the TypeScript and Python tests
	npm test && python -m pytest tests -q

install: ## install the Python package in development mode
	pip install -e ".[test]"

server: ## serve the decks API and the built interface (`datalayer decks server`)
	datalayer decks server

example: build-app ## build and serve the welcome deck
	datalayer decks server examples/welcome/welcome.yaml

example-ai-install: install build-app ## install what `make example-ai` needs: the Python package, and the interface with the AI agents plugin bundled

example-ai: ## serve the welcome deck, the Decks agent beside the slides (run `make example-ai-install` once)
	datalayer decks server examples/welcome/welcome.yaml

dev-app: ## the interface on :5190 against a server on :8797
	npm run dev --prefix app

publish-npm: clean build-lib ## publish the TypeScript package (lib/ and style/), then every plugin package not marked private
	npm publish --access public
	@set -e; for dir in plugins/*/; do \
		[ -f "$$dir/package.json" ] || continue; \
		name=$$(node -p "require('./$$dir/package.json').name"); \
		private=$$(node -p "require('./$$dir/package.json').private === true"); \
		if [ "$$private" = "true" ]; then \
			echo "[publish] $$name is private, skipped"; \
			continue; \
		fi; \
		echo "[publish] $$name"; \
		( cd "$$dir" && npm run clean && npm run build && npm publish ); \
	done
	@echo open https://www.npmjs.com/package/@datalayer/decks

publish-pypi: # publish the pypi package
	git clean -fdx && \
		python -m build
	@exec echo
	@exec echo twine upload ./dist/*-py3-none-any.whl
	@exec echo
	@exec echo https://pypi.org/project/datalayer-decks/#history
