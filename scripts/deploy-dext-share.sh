#!/usr/bin/env bash
# Publishes the shared web version to a Dext Share site (https://<slug>.dext.sh): the app, built to use the
# site's backend, and that backend (apps/web/server, with the Dext Share adapter). Plans live in the site's
# database, so redeploying never touches them. To host it elsewhere, see apps/web/server/node.js.
#   scripts/deploy-dext-share.sh <slug>
# Needs the dext-share CLI, signed in once with `dext-share login`.
set -euo pipefail
SLUG="${1:?Usage: scripts/deploy-dext-share.sh <slug>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

VITE_ROADMAP_API=/__api/backend pnpm --dir "$ROOT" --filter @gantt/web build
cp -R "$ROOT/apps/web/dist/." "$OUT/"
(cd "$ROOT/apps/web" && node server/build-dext-share.mjs "$OUT/backend.js")
# A folder upload syncs: old hashed assets the new build no longer has are removed.
(cd "$OUT" && dext-share upload --slug "$SLUG" ./)
echo "https://$SLUG.dext.sh/"
