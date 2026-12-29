#!/usr/bin/env bash
# Publishes the compose file Portainer deploys:
#
#   fork/publish-stack.sh <repository address> <version> <commit it was built from>
#
# It is Yuvomi's own compose file with this fork's image and fork/stack-network.yml, so new
# settings arrive with the updates. It goes to the branch "live", where nothing else is.
set -euo pipefail

address=$1 tag=$2 commit=$3 branch=live
source=docs/docker-compose.portainer.yml
[[ "$tag" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{7}$ ]] || { echo "Not an image version: '$tag'" >&2; exit 1; }

original='^    image: ghcr\.io/ulsklyc/yuvomi:latest$'
count=$(grep -c '^ *image:' "$source" || true)
[ "$count" = 1 ] && grep -q "$original" "$source" || { echo "$source: expected Yuvomi's image and no other" >&2; exit 1; }
! grep -qE '^( {4})?networks:' "$source" || { echo "$source: has networks of its own now" >&2; exit 1; }

# An old run started again must not replace a newer version: the database may be newer too.
head=$(git ls-remote --exit-code --heads "$address" refs/heads/main | cut -f1) || { echo "Cannot reach the repository" >&2; exit 1; }
if [ "$head" != "$commit" ]; then
  echo "main has moved on: its newest commit is deployed instead of $tag"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
{
  echo "# Written by fork-deploy.yml, do not edit: the next deployment replaces it."
  sed "s#$original#    image: ghcr.io/sesnorre/yuvomi:$tag#" "$source"
  cat fork/stack-network.yml
} > "$work/stack.yml"

# Exit code 2: the repository answers, but the branch does not exist yet.
found=0
git ls-remote --exit-code --heads "$address" "refs/heads/$branch" > /dev/null || found=$?
case $found in
  0) git clone --quiet --depth 1 --branch "$branch" --config core.autocrlf=false "$address" "$work/live" ;;
  2)
    git init --quiet --initial-branch="$branch" "$work/live"
    git -C "$work/live" config core.autocrlf false
    git -C "$work/live" remote add origin "$address"
    ;;
  *) echo "Cannot reach the repository" >&2; exit 1 ;;
esac

cp "$work/stack.yml" "$work/live/docker-compose.yml"
git -C "$work/live" add docker-compose.yml
if git -C "$work/live" diff --cached --quiet; then
  echo "Portainer already has $tag"
  exit 0
fi
git -C "$work/live" \
  -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit --quiet --message "Deploy Yuvomi $tag"
git -C "$work/live" push --quiet origin "HEAD:refs/heads/$branch"
echo "Published $tag"
