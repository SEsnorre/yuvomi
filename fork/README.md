# This fork

[Yuvomi](https://github.com/ulsklyc/yuvomi) with a few additions, kept up to date by itself:

- **Priority colors:** each member picks their own under **Settings > Modules > Tasks**.
- **Unassigned:** a filter for tasks that belong to nobody.
- **Overview filters:** the Tasks tile takes people, priority, tag and "due by today", the
  Calendar tile takes people. Phones offer these options too and share them with the computer.

## How an update arrives

1. Every night `fork-update.yml` merges Yuvomi's newest release on a branch and tests it.
2. If everything is green, `main` moves there.
3. `fork-deploy.yml` builds the image `ghcr.io/sesnorre/yuvomi` and publishes
   `docker-compose.yml` with its version on the branch `live`.
4. Portainer watches `live` and redeploys.

The compose file is Yuvomi's own (`docs/docker-compose.portainer.yml`) with this fork's image
and the network in `stack-network.yml`. Secrets are not in it; they are entered in Portainer.

If something goes wrong, the server keeps its version and an issue opens here. "Update to …
failed" is tried again the night after the issue is closed.

## Set up Portainer

The data is in volumes named after the stack. **The new stack needs exactly the name of the old
one,** otherwise Yuvomi starts empty.

1. In Yuvomi, make a backup under **Settings > Household > Backup and restore** and keep the
   database key somewhere else.
2. In Portainer, note the name of the old stack and copy its environment variables.
3. Remove the old stack, but not its volumes.
4. Add a stack with the same name from a Git repository: `https://github.com/SEsnorre/yuvomi`,
   reference `refs/heads/live`, compose path `docker-compose.yml`. Paste the variables and turn on
   GitOps updates.

## Pause, and go back

- **Pause deployments:** set the repository variable `DEPLOY_ENABLED` to `false`.
- **Go back:** pause, restore a backup from before the update, and put the older version into
  `docker-compose.yml` on `live`. An older image alone may not open a newer database.

## Rules for changes

- Never edit Yuvomi's workflow files or `server/openapi/`: they change with nearly every release.
- Put logic into files of its own and mark the small hooks in Yuvomi's code with "Fork:".
- Keep Yuvomi's release tags (`v…`) out of this repository. With one, Yuvomi's changelog check
  fails as soon as an update skips a release; without any, it leaves itself out.
- Draw page snapshots with `fork-snapshots.yml`, not on your own computer.
