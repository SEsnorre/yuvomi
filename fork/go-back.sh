#!/usr/bin/env bash
# Puts a backup back for an older version. Run it on the server:
#
#   bash go-back.sh <older version, e.g. 2.104.0-6ed6bb6, or a whole image name> <file in /backups>
#
# Restoring in Yuvomi's settings is not enough: the newer version upgrades the backup at once,
# and the older one then refuses to start. This does it while Yuvomi is stopped, and leaves it
# stopped; the replaced database stays next to it as yuvomi.db.pre-restore-<time>.
# The steps are those of docs/installation.md, "Restore", without a compose file.
set -euo pipefail

[ $# = 2 ] || { echo "Usage: bash go-back.sh <older version> <file in /backups>" >&2; exit 2; }
container=${CONTAINER:-yuvomi}
image=$1 backup=/backups/$(basename "$2")
[[ "$image" == */* ]] || image="ghcr.io/sesnorre/yuvomi:$image"

docker inspect "$container" > /dev/null
older() { # <shell script>: runs it in the older version, on the same volumes and database key
  docker run --rm --volumes-from "$container" --env BACKUP="$backup" \
    --env-file <(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" | grep '^DB_') \
    --entrypoint sh "$image" -c "$1"
}

# Nothing is stopped or changed unless the older version can read the backup.
older 'node server/check-backup.js "$BACKUP"'
docker stop --time 30 "$container" > /dev/null
older 'set -eu
  target="${DB_PATH:-/data/yuvomi.db}"
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  if [ -f "$target" ]; then
    cp "$target" "$target.pre-restore-$stamp.0.partial"; sync
    mv "$target.pre-restore-$stamp.0.partial" "$target.pre-restore-$stamp"
  fi
  staging="$target.restore-tmp-0-$stamp"
  cp "$BACKUP" "$staging"
  chmod 600 "$staging" 2>/dev/null || true
  chown node:node "$staging" 2>/dev/null || true
  sync
  if [ -f "$target-wal" ]; then mv "$target-wal" "$target.pre-restore-$stamp-wal"; fi
  rm -f "$target-shm"; sync
  mv "$staging" "$target"; sync'

echo "The backup is in place and $container is stopped. Do not start it as it is: put"
echo "$image into docker-compose.yml on the branch live. Portainer starts that version."
