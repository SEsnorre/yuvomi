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

Expect such an issue now and then even without a conflict: when Yuvomi restyles a page this fork
adds to (overview, tasks, its settings), the stored page snapshots no longer match. Merge the
release by hand, redraw them with `fork-snapshots.yml`, read the difference and commit it.

The run "CI" always ends red here: Yuvomi's restore drill needs its own releases. What counts is
its job "CI gate", and "Fork gate" in "Fork Checks".

## Set up Portainer

The data is in volumes named after the stack. **The new stack needs exactly the name of the old
one,** otherwise Yuvomi starts empty.

1. Set the repository variable `DEPLOY_ENABLED` to `true` and run **Fork Deploy** on `main`. Go on
   only when the branch `live` exists and holds `docker-compose.yml`.
2. Compare the version on Yuvomi's login page with the one in that file. If the server's is higher,
   stop and update this fork first: an older version refuses to open a newer database.
3. In Yuvomi, switch off the old add-on "Task priority colors" under **Settings > Modules**. The
   colors are built in now, and two pages for them would get in each other's way.
4. Make a backup under **Settings > Household > Backup and restore**, download it and keep the
   database key somewhere else.
5. In Portainer, note the name of the old stack and copy its environment variables.
6. Remove the old stack, but not its volumes.
7. Add a stack with the same name from a Git repository: `https://github.com/SEsnorre/yuvomi`,
   reference `refs/heads/live`, compose path `docker-compose.yml`. Paste the variables and turn on
   GitOps updates.

## Pause, and go back

**Pause deployments:** set the repository variable `DEPLOY_ENABLED` to `false`.

**Go back to an older version.** Its image alone may refuse the newer database, and a backup
restored in the settings is upgraded at once. So, in this order:

1. Pause deployments.
2. Choose a backup from before the update. Yuvomi makes one every night and keeps seven:
   `docker exec yuvomi ls -l /backups`
3. On the server, with the older version and that file:

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/SEsnorre/yuvomi/main/fork/go-back.sh
   bash go-back.sh 2.104.0-6ed6bb6 yuvomi-backup-….db
   ```

   It checks the backup, stops Yuvomi and puts the backup in place.
4. Put the older version into `docker-compose.yml` on the branch `live`. Portainer starts it.

What was entered after that backup is gone from Yuvomi; the replaced database stays in the volume.

## Rules for changes

- Never edit Yuvomi's workflow files or `server/openapi/`: they change with nearly every release.
- Put logic into files of its own and mark the small hooks in Yuvomi's code with "Fork:".
- Keep Yuvomi's release tags (`v…`) out of this repository. With one, Yuvomi's changelog check
  fails as soon as an update skips a release; without any, it leaves itself out.
- Draw page snapshots with `fork-snapshots.yml`, not on your own computer.
