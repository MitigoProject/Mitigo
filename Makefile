.PHONY: help install dev build build-docker test lint up down logs go-live \
	firebase-build firebase-deploy clean

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "%-16s %s\n", $$1, $$2}'

install: ## Install dependencies (main app + firebase-app)
	npm ci
	cd firebase-app && npm ci

dev: ## Run the main app dev server
	npm run dev

build: ## Production build (Cloudflare Worker output + obfuscation)
	npm run build

build-docker: ## Node-server build for Docker (vite.config.docker.ts)
	npm run build:docker

test: ## Run the test suite
	npm test

lint: ## Lint the repo
	npm run lint

up: ## Build and start both apps with Docker Compose
	docker compose up -d --build

down: ## Stop the Docker Compose services
	docker compose down

logs: ## Follow main app logs
	docker compose logs -f mitigo

firebase-build: ## Build the Firebase SPA
	cd firebase-app && npm ci && npm run build

firebase-deploy: firebase-build ## Deploy SPA + Firestore rules to Firebase Hosting
	firebase deploy --only hosting,firestore:rules,firestore:indexes

clean: ## Remove build outputs
	rm -rf .output firebase-app/dist

go-live: ## Run automated go-live checks (make go-live BASE_URL=https://yourdomain [KEY=mtg_... PROJECT=<id>])
	node scripts/go-live-check.mjs $(BASE_URL) $(if $(KEY),--key $(KEY),) $(if $(PROJECT),--project $(PROJECT) --create-draft,)
