#!/usr/bin/env bash
# Opens a GitHub issue about a failed workflow run, or comments on the open issue
# with the same title, so repeated failures stay in one place.
#   scripts/report-failure.sh "<issue title>" [label]
# Needs GH_TOKEN (issues: write), GH_REPO and RUN_URL. DETAILS may hold extra lines
# for the body: counts only, never personal data (issues here are public).
# The label is created when it is missing.
set -euo pipefail

title="${1:?usage: scripts/report-failure.sh <issue title> [label]}"
label="${2:-}"
: "${RUN_URL:?RUN_URL is not set}"

body="$(printf 'The workflow run failed: %s\n' "$RUN_URL")"
if [[ -n "${DETAILS:-}" ]]; then
  body="$(printf '%s\n\n%s\n' "$body" "$DETAILS")"
fi
body="$(printf '%s\n\nWhat to check: docs/engineering/OPERATIONS.md, section 5.\n' "$body")"

existing="$(gh issue list --state open --limit 200 --json number,title |
  jq -r --arg t "$title" '[.[] | select(.title == $t)][0].number // empty')"

if [[ -n "$existing" ]]; then
  gh issue comment "$existing" --body "$body"
  exit 0
fi

args=(--title "$title" --body "$body")
if [[ -n "$label" ]]; then
  gh label create "$label" --color D93F0B --description "A scheduled job failed" 2>/dev/null || true
  # Use the label only if it is really there.
  if gh label list --limit 200 --json name | jq -e --arg l "$label" 'any(.[]; .name == $l)' >/dev/null; then
    args+=(--label "$label")
  fi
fi
gh issue create "${args[@]}"
