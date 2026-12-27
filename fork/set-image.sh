#!/usr/bin/env bash
# Writes a new image version into a compose file: fork/set-image.sh <file> <image> <tag>
# Fails, and changes nothing, unless exactly one line uses the image.
set -euo pipefail

file=$1 image=$2 tag=$3
[[ "$tag" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{7}$ ]] || { echo "Not an image version: '$tag'" >&2; exit 1; }

line="^( *image: ${image//./\\.}):[^ ]+$"
count=$(grep -cE "$line" "$file" || true)
[ "$count" = 1 ] || { echo "$file: expected one line with $image, found $count" >&2; exit 1; }
sed -i -E "s#$line#\1:$tag#" "$file"
