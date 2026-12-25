#!/usr/bin/env bash
#
# Decides whether a pull request changes only guides, so CI can leave out the
# type check and Jest. Writes `docs_only=true` or `docs_only=false` to
# $GITHUB_OUTPUT and says why in the log.
#
# HEAD must be the merge commit GitHub builds for a pull request: its first
# parent is the base branch and its second is $PR_HEAD_SHA. The difference from
# the first parent is the whole pull request, however many commits it has.
#
# The list names what may be skipped, so anything new is checked in full.
# WHATS_NEW.md and whats-new/ stay off it: app.config.ts, the scripts and the
# tests read them. Take a file off the list when a test or script reads it.

set -uo pipefail

decide() {
  echo "docs_only=$1" >> "${GITHUB_OUTPUT:-/dev/null}"
  echo "$2"
  exit 0
}

parents="$(git rev-list --parents -n 1 HEAD)" || decide false "Running every check: HEAD could not be read."
read -r _ base head extra <<< "$parents"
if [ -z "${base:-}" ] || [ -n "${extra:-}" ] || [ -z "${PR_HEAD_SHA:-}" ] || [ "${head:-}" != "$PR_HEAD_SHA" ]; then
  decide false "Running every check: HEAD is not this pull request's merge commit."
fi

list="$(mktemp)" || decide false "Running every check: no temporary file."
trap 'rm -f "$list"' EXIT
# --no-renames, so a source file moved into docs/ still counts as a source change.
git diff --name-only --no-renames -z "$base" HEAD > "$list" ||
  decide false "Running every check: the comparison with the base failed."

count=0
while IFS= read -r -d '' file; do
  count=$((count + 1))
  case "$file" in
    AGENTS.md | ENGINEERING.md | README.md | docs/*.md) ;;
    *) decide false "Running every check: $file is not a guide." ;;
  esac
done < "$list"

[ "$count" -gt 0 ] || decide false "Running every check: no changed files were found."
decide true "::notice::Type check and Jest skipped: all $count changed files are guides that no test or script reads."
