#!/usr/bin/env bash
#
# Smoke-test the packaged CLI, not the source tree: pack the tarball, install it
# into a throwaway project, and drive the real `retrograde` binary.
#
# No API key is used and no AI request is made - the checks here are the ones
# that must hold before any key exists.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "==> Building"
npm --prefix "$repo_root" run build --silent

echo "==> Packing"
tarball="$(cd "$work" && npm pack "$repo_root" --silent | tail -1)"
tarball="$work/$tarball"
test -f "$tarball" || { echo "npm pack produced no tarball"; exit 1; }

echo "==> Installing $(basename "$tarball") into a clean project"
project="$work/project"
mkdir -p "$project"
cd "$project"
npm init -y >/dev/null
npm install --no-audit --no-fund --silent "$tarball"

cli="$project/node_modules/.bin/retrograde"
test -x "$cli" || { echo "bin/retrograde is missing from the package"; exit 1; }

echo "==> retrograde --version"
"$cli" --version

echo "==> retrograde extract --help"
"$cli" extract --help | grep -q -- '--no-interactive'

echo "==> retrograde extract --no-interactive with no API key fails actionably"
# A missing key must be a clear failure, never an interactive prompt that hangs.
output="$(env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY "$cli" extract --no-interactive 2>&1 && echo "__EXIT_ZERO__" || true)"
if grep -q '__EXIT_ZERO__' <<<"$output"; then
  echo "expected a non-zero exit with no API key, got success"
  echo "$output"
  exit 1
fi
grep -q 'ANTHROPIC_API_KEY' <<<"$output" || {
  echo "failure message did not name the environment variable to set:"
  echo "$output"
  exit 1
}

echo "==> Packaged CLI smoke test passed"
