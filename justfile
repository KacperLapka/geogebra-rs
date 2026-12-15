# justfile — build front door for geogebra-rs.
#
# Generated WASM packages (do not edit or commit):
#   frontend/src/lib/pkg_math  <- crates/math_engine
#   frontend/src/lib/pkg_plot  <- crates/plot_engine

set shell := ["bash", "-euo", "pipefail", "-c"]

math_pkg := "frontend/src/lib/pkg_math"
plot_pkg := "frontend/src/lib/pkg_plot"

default:
    @just --list

# One-time local setup.
setup:
    command -v wasm-pack >/dev/null || { echo "wasm-pack not found; install it with: cargo install wasm-pack"; exit 1; }
    rustup target add wasm32-unknown-unknown
    npm --prefix frontend ci
    npm --prefix e2e ci
    npm --prefix e2e run browsers:install

# Build both WASM engines into the paths SvelteKit imports.
wasm:
    rm -rf {{math_pkg}} {{plot_pkg}}
    wasm-pack build crates/math_engine --target web --out-dir ../../{{math_pkg}} --no-gitignore
    wasm-pack build crates/plot_engine --target web --out-dir ../../{{plot_pkg}} --no-gitignore

# Debug WASM builds for a faster Rust edit loop.
wasm-dev:
    rm -rf {{math_pkg}} {{plot_pkg}}
    wasm-pack build crates/math_engine --target web --dev --out-dir ../../{{math_pkg}} --no-gitignore
    wasm-pack build crates/plot_engine --target web --dev --out-dir ../../{{plot_pkg}} --no-gitignore

# Local Postgres from docker-compose.yml, waiting until it accepts connections.
db:
    #!/usr/bin/env bash
    set -euo pipefail
    docker compose up -d postgres
    for _ in $(seq 1 30); do
        docker exec my_postgres pg_isready -U myuser -d mydb >/dev/null 2>&1 && exit 0
        sleep 1
    done
    echo "Postgres did not become ready" >&2
    exit 1

db-down:
    docker compose down

# API (reads .env; migrations run on startup).
api:
    cargo run -p api

# SvelteKit dev server.
web:
    npm --prefix frontend run dev

# Build WASM, then run the API and Vite together.
dev: wasm-dev
    #!/usr/bin/env bash
    set -euo pipefail
    trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
    ( cd frontend && npm run dev ) &
    cargo run -p api &
    wait -n

# Format Rust and frontend sources.
fmt:
    cargo fmt --all
    npm --prefix frontend run format

# Rust unit tests for the whole workspace (host targets).
test-unit:
    cargo test --workspace

# Frontend unit tests (vitest).
test-unit-front:
    npm --prefix frontend test

# WASM-only tests: wasm_interface and the JsValue conversions, under node.
test-wasm:
    wasm-pack test --node crates/plot_engine

# API end-to-end test: brings Postgres up, builds and runs the API, asserts on it.
test-api:
    ./scripts/test-api.sh

# End-to-end tests (Playwright + Cucumber); needs `just setup` and `just wasm`.
test-e2e:
    test -d e2e/node_modules || { echo "missing e2e dependencies; run 'just setup' first"; exit 1; }
    test -d {{plot_pkg}} || { echo "missing WASM packages; run 'just wasm' first"; exit 1; }
    npm --prefix e2e test

# End-to-end tests without the scenarios tagged @unimplemented.
test-e2e-implemented:
    test -d e2e/node_modules || { echo "missing e2e dependencies; run 'just setup' first"; exit 1; }
    test -d {{plot_pkg}} || { echo "missing WASM packages; run 'just wasm' first"; exit 1; }
    npm --prefix e2e run test:implemented

# Unit tests for Rust, frontend and WASM.
test: test-unit test-unit-front test-wasm

# Fast local checks; no production bundle.
check:
    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    just test-unit test-unit-front
    cargo check -p math_engine -p plot_engine --target wasm32-unknown-unknown
    npm --prefix frontend run check
    npm --prefix frontend run lint

# Production build.
build: wasm
    npm --prefix frontend run build
    cargo build --release -p api

# What CI should run.
ci: check build

# Remove build artifacts.
clean:
    cargo clean
    rm -rf {{math_pkg}} {{plot_pkg}} frontend/.svelte-kit frontend/build frontend/dist
    rm -rf e2e/.features-gen e2e/test-results e2e/playwright-report

# Show the tools this project expects.
doctor:
    @echo "rustc:     $(rustc --version)"
    @echo "cargo:     $(cargo --version)"
    @echo "wasm-pack: $(wasm-pack --version)"
    @echo "node:      $(node --version)"
    @echo "npm:       $(npm --version)"
    @echo "playwright: $(npm --prefix e2e exec --silent -- playwright --version 2>/dev/null || echo 'not installed')"
    @echo "docker:    $(docker --version)"
