#!/usr/bin/env bash
# Waits until a commit has passed a workflow. Exit 0 only if it has.
#
#   fork/wait-for-green.sh <ci.yml|fork-checks.yml> <branch> <commit>
#
# What counts is the job that sums up the workflow, not the run: in a fork ci.yml
# is always red, because its restore drill finds no releases here (fork-checks.yml
# runs that drill against the releases of the original project).
# Uses a run that is already there, otherwise starts one on the branch.
# Needs GH_TOKEN with actions: write.
set -euo pipefail

workflow=$1 branch=$2 sha=$3
poll=${POLL_SECONDS:-30}
grace=${GRACE_SECONDS:-90}   # a push needs a moment until its run shows up
limit=${WAIT_SECONDS:-3600}

case "$workflow" in
  ci.yml) gate='CI gate' ;;
  fork-checks.yml) gate='Fork gate' ;;
  *) echo "Unknown workflow: $workflow" >&2; exit 2 ;;
esac

started=no
last=''
while (( SECONDS < limit )); do
  # A failed request says nothing about the tests: ask again.
  if runs=$(gh run list --workflow "$workflow" --commit "$sha" --limit 20 \
    --json databaseId,status --jq '.[] | "\(.databaseId) \(.status)"'); then
    pending=no
    last=''
    while read -r id status; do
      [ -n "$id" ] || continue
      if ! result=$(gh run view "$id" --json jobs --jq ".jobs[] | select(.name == \"$gate\") | .conclusion"); then
        pending=yes
        continue
      fi
      if [ "$result" = success ]; then
        echo "$workflow: green (run $id)"
        exit 0
      fi
      [ "$status" = completed ] || pending=yes
      last="$last run $id: ${result:-no result};"
    done <<< "$runs"

    if [ -n "$last" ] && [ "$pending" = no ]; then
      echo "$workflow: not green:$last" >&2
      exit 1
    fi
    if [ -z "$runs" ] && [ "$started" = no ] && (( SECONDS >= grace )); then
      if [ "$(gh api "repos/{owner}/{repo}/commits/$branch" --jq .sha)" != "$sha" ]; then
        echo "$workflow: no run for $sha, and $branch has moved on" >&2
        exit 1
      fi
      gh workflow run "$workflow" --ref "$branch"
      started=yes
    fi
  fi
  sleep "$poll"
done
echo "$workflow: not finished after $limit seconds:${last:- no run}" >&2
exit 1
