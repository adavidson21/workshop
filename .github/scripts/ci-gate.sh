#!/usr/bin/env bash
# Did 'checks' pass well enough to release? Usage: ci-gate.sh <run id> <attempt>
# Prints one "- name: conclusion (url)" line per job that blocks the release, and exits 1 if there is any.
# Every job must be green, with one exception: a macOS job that GitHub cancelled before any macOS runner picked it
# up (no runner, no steps). That is GitHub's macOS capacity, not our code: it happened on 2026-12-01 and 2026-12-07.
# A macOS job that ran and failed, or timed out mid-run, still blocks. Waived jobs are printed as warnings.
set -euo pipefail
run=$1; attempt=$2
jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/attempts/$attempt/jobs?per_page=100")
waived=$(jq -r '.jobs[] | select(.conclusion == "cancelled" and (.name | test("macos"; "i")) and ((.runner_name // "") == "") and ((.steps // []) | length) == 0) | .name' <<<"$jobs")
while IFS= read -r name; do
  [ -n "$name" ] && echo "::warning::$name never got a macOS runner from GitHub, so it did not run. Not holding the release for it."
done <<<"$waived"
blocking=$(jq -r '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped")
  | select((.conclusion == "cancelled" and (.name | test("macos"; "i")) and ((.runner_name // "") == "") and ((.steps // []) | length) == 0) | not)
  | "- \(.name): \(.conclusion // .status) (\(.html_url))"' <<<"$jobs")
if [ -n "$blocking" ]; then printf '%s\n' "$blocking"; exit 1; fi
