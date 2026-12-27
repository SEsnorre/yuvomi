#!/usr/bin/env bash
# Merges a release of the original project into a branch of its own.
#
#   fork/merge-release.sh <tag> <address of the original repository>
#
# Run it on main. Pushes nothing. Writes to $GITHUB_OUTPUT:
#   state=current                        main already contains the release
#   state=conflict  files=<names>        nothing was changed
#   state=merged    branch=, commit=     ready to be tested
set -euo pipefail

tag=$1 upstream=$2
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Not a release tag: '$tag'" >&2; exit 1; }

git fetch --quiet --no-tags "$upstream" "+refs/tags/$tag:refs/tags/$tag"
if git merge-base --is-ancestor "$tag^{commit}" HEAD; then
  echo "main already contains $tag"
  echo 'state=current' >> "$GITHUB_OUTPUT"
  exit 0
fi

export GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
start=$(git rev-parse --abbrev-ref HEAD)
branch="update/$tag"
git switch --quiet --force-create "$branch"

if git merge --quiet --no-ff --no-edit --message "Merge Yuvomi $tag" "$tag"; then
  { echo 'state=merged'; echo "branch=$branch"; echo "commit=$(git rev-parse HEAD)"; } >> "$GITHUB_OUTPUT"
  exit 0
fi

files=$(git diff --name-only --diff-filter=U | paste -sd ' ')
git merge --abort
git switch --quiet "$start"
[ -n "$files" ] || { echo "Merging $tag failed, but not because of a conflict" >&2; exit 1; }
echo "Conflicts with $tag: $files"
{ echo 'state=conflict'; echo "files=$files"; } >> "$GITHUB_OUTPUT"
