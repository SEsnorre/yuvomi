#!/usr/bin/env bash
# Lets the following steps of a job push with a deploy key: fork/git-ssh.sh (reads DEPLOY_KEY)
# GitHub's own host keys come from its API, so nobody can stand in for the server.
set -euo pipefail

[ -n "${DEPLOY_KEY:-}" ] || { echo '::error::The deploy key is missing in the environment "deploy".' >&2; exit 1; }
dir="$RUNNER_TEMP/ssh"
mkdir -p "$dir"
chmod 700 "$dir"
(umask 077; printf '%s\n' "$DEPLOY_KEY" > "$dir/key")
gh api meta --jq '.ssh_keys[] | "github.com \(.)"' > "$dir/known_hosts"
echo "GIT_SSH_COMMAND=ssh -i $dir/key -o IdentitiesOnly=yes -o UserKnownHostsFile=$dir/known_hosts -o StrictHostKeyChecking=yes" >> "$GITHUB_ENV"
