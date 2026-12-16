.DEFAULT_GOAL := help
.PHONY: help setup doctor check test integration examples bench format archive

help:
	@printf '%s\n' \
	  'make setup        npm ci, then check the toolchain' \
	  'make check        lint, typecheck and unit tests (every change)' \
	  'make integration  real Chromium and FFmpeg tests (changes to src/)' \
	  'make examples     render checks of every example' \
	  'make bench        render timings on fixed scenes' \
	  'make format       apply formatting and safe lint fixes' \
	  'make archive      snapshot sources, productions included, into ~/tmp/backup/frame'

setup:
	npm ci
	@./bin/frame doctor

doctor:
	@./bin/frame doctor

check:
	npm run check

test: check

integration:
	npm run test:integration

examples:
	npm run test:examples

bench:
	npm run bench

format:
	npm run format

archive:
	@./scripts/archive.sh
