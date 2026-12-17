#!/usr/bin/env bash
# Everything a release must pass, in order: the fast gate, real-toolchain tests, a fresh render
# and verification of every example, and a clean install of the source archive. It wants an
# otherwise idle machine with a GPU, run as FRAME_GL=gpu: the photoreal example refuses to
# path-trace on the CPU. `npm run check` stays the per-change gate.
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/frame-release-XXXXXX")"
trap 'rm -rf -- "$SCRATCH"' EXIT

step() { printf '\n== %s\n' "$*"; }

step 'lint, typecheck, unit tests'
npm run --silent check

step 'integration tests'
npm run --silent test:integration

step 'example tests'
npm run --silent test:examples

examples="$(./bin/frame list --json | node -e '
    const { productions } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    for (const p of productions) if (p.id.startsWith("examples/")) console.log(p.id);
')"
for id in $examples; do
    step "render and verify $id"
    ./bin/frame render "$id" --fresh
    ./bin/frame verify "$id"
done

step 'source archive: clean install and checks'
FRAME_ARCHIVE_DIR="$SCRATCH" ./scripts/archive.sh
mkdir "$SCRATCH/tree"
tar -xzf "$SCRATCH"/frame-source-*.tar.gz -C "$SCRATCH/tree"
(cd "$SCRATCH/tree" && npm ci --silent && npm run --silent check && npm run --silent test:examples)

printf '\nRelease checks passed.\n'
