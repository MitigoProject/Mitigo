.PHONY: help install dev build test lint clean

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "%-16s %s\n", $$1, $$2}'

install: ## Install dependencies
	npm ci

dev: ## Run the local dev server
	npm run dev

build: ## Build the app
	npm run build

test: ## Run the test suite
	npm test

lint: ## Lint the repo
	npm run lint

clean: ## Remove build outputs
	rm -rf .output
