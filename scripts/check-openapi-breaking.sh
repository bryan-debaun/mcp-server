#!/usr/bin/env sh
# Compare two OpenAPI specs and fail on changes that would break a consumer of
# the REST contract (issue #204). bryandebaun.dev is built against this spec
# through a generated TypeScript client, so "breaking" means "the website's
# code could stop compiling or start misbehaving".
#
# Usage: scripts/check-openapi-breaking.sh <base-spec> <revision-spec>
#
# Environment:
#   OASDIFF          oasdiff binary to run (default: oasdiff on PATH)
#   ALLOW_BREAKING   "true" accepts breaking changes (CI sets this from the
#                    PR's `breaking-change` label); the report still prints
#   SUMMARY_FILE     if set, a markdown changelog is appended to it (CI passes
#                    $GITHUB_STEP_SUMMARY)
#
# Severity overrides live in .github/oasdiff-levels.txt (one `<check-id> <LEVEL>`
# per line; oasdiff rejects comments there, so the reasons are recorded here):
#   response-optional-property-removed ERR
#       oasdiff rates this INFO, since an optional field may be absent anyway.
#       For a generated TypeScript client it is a compile break: the website
#       code that reads `book.isbn` stops type-checking.
set -eu

base=${1:?usage: check-openapi-breaking.sh <base-spec> <revision-spec>}
rev=${2:?usage: check-openapi-breaking.sh <base-spec> <revision-spec>}
oasdiff=${OASDIFF:-oasdiff}
levels="$(dirname "$0")/../.github/oasdiff-levels.txt"

if [ -n "${SUMMARY_FILE:-}" ]; then
    {
        echo "## REST contract changes"
        echo
        "$oasdiff" changelog "$base" "$rev" --format markdown --severity-levels "$levels"
    } >>"$SUMMARY_FILE"
fi

rc=0
"$oasdiff" breaking "$base" "$rev" --fail-on ERR --severity-levels "$levels" || rc=$?

# oasdiff exits 1 for "breaking changes found" and 100+ for its own errors
# (unreadable spec, bad levels file). Only the former may be waived by the
# label; a check that could not run must never pass.
case $rc in
    0) exit 0 ;;
    1) ;;
    *)
        echo "oasdiff failed to run (exit $rc); the contract was not checked." >&2
        exit "$rc"
        ;;
esac

if [ "${ALLOW_BREAKING:-false}" = "true" ]; then
    echo "Breaking REST contract change accepted: the PR is labelled 'breaking-change'."
    echo "Ship it as a major version of the client, and update bryandebaun.dev in step."
    exit 0
fi

cat >&2 <<'EOF'

This change breaks the REST contract bryandebaun.dev is built against.

Prefer expand/contract: add the new field or route alongside the old one,
ship and update the website, then remove the old one in a later PR.
If the break is intended, label the PR 'breaking-change'.
EOF
exit 1
