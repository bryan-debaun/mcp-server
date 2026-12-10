#!/usr/bin/env sh
# Decide the next version of @bryandebaun/mcp-client (issue #205).
#
# The last published version is the newest `mcp-client-v*` tag. The spec at
# that tag is compared with the working tree's openapi/openapi.json:
#   breaking contract change (same rules as the PR gate, #204) -> major
#   any other spec change                                     -> minor
#   spec unchanged but packages/mcp-client changed            -> patch
#   nothing changed                                           -> none
# FORCE=patch|minor|major publishes even when nothing changed (used to check
# that trusted publishing works). It never lowers a computed bump.
#
# Prints `previous=`, `bump=` and `next=` lines, ready for $GITHUB_OUTPUT.
# Exit 2: no tag yet, so the first publish has not happened (see
# packages/mcp-client/README.md, "First publish").
#
# Environment: OASDIFF (default: oasdiff on PATH), FORCE (optional).
set -eu

oasdiff=${OASDIFF:-oasdiff}
root=$(git rev-parse --show-toplevel)
cd "$root"

prev_tag=$(git tag -l 'mcp-client-v*' --sort=-v:refname | head -n 1)
if [ -z "$prev_tag" ]; then
    echo "No mcp-client-v* tag: the package has not been published yet." >&2
    echo "Do the first publish by hand (packages/mcp-client/README.md, 'First publish')." >&2
    exit 2
fi
prev=${prev_tag#mcp-client-v}

base=$(mktemp)
trap 'rm -f "$base"' EXIT
git show "$prev_tag:openapi/openapi.json" >"$base"

# Same severity overrides as the PR gate, so "breaking" means one thing.
set -- --fail-on ERR
if [ -f .github/oasdiff-levels.txt ]; then
    set -- "$@" --severity-levels .github/oasdiff-levels.txt
fi

bump=none
rc=0
"$oasdiff" breaking "$base" openapi/openapi.json "$@" >/dev/null || rc=$?
case $rc in
    0) ;;
    1) bump=major ;;
    *) echo "oasdiff breaking failed (exit $rc)" >&2; exit "$rc" ;;
esac

if [ "$bump" = none ]; then
    rc=0
    "$oasdiff" diff "$base" openapi/openapi.json --fail-on-diff >/dev/null || rc=$?
    case $rc in
        0) ;;
        1) bump=minor ;;
        *) echo "oasdiff diff failed (exit $rc)" >&2; exit "$rc" ;;
    esac
fi

if [ "$bump" = none ] && ! git diff --quiet "$prev_tag" HEAD -- packages/mcp-client; then
    bump=patch
fi

rank() {
    case $1 in major) echo 3 ;; minor) echo 2 ;; patch) echo 1 ;; *) echo 0 ;; esac
}
if [ -n "${FORCE:-}" ] && [ "$(rank "$FORCE")" -gt "$(rank "$bump")" ]; then
    bump=$FORCE
fi

next=$(echo "$prev" | awk -F. -v b="$bump" '{
    if (b == "major") { $1++; $2 = 0; $3 = 0 }
    else if (b == "minor") { $2++; $3 = 0 }
    else if (b == "patch") { $3++ }
    print $1 "." $2 "." $3
}')

echo "previous=$prev"
echo "bump=$bump"
echo "next=$next"
