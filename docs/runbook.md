# Runbook

## Deploy

Pushing to `main` deploys to the team's own server, an Oracle Cloud Always Free VM in Mumbai
(Vercel Hobby's CPU allowance ran out and paused the site in November 2026). The "Deploy" GitHub
Action (`.github/workflows/deploy.yml`) is one ordered pipeline:

1. lint, typecheck and every test (database ones included, on a Postgres 17 service), then
   `next build` once;
2. upload the bundle to the server, then apply any migration production doesn't have yet (the
   server's `.env` says which database is live: Supabase through the secret
   `PRODUCTION_DIRECT_URL`, or our own server's through an SSH tunnel);
3. switch the server over (`deploy/release.sh`): a new folder per release, then wait for
   `/api/ready` (database answers, every migration the code needs applied). If it doesn't come up
   in 90 s, the release that was live comes back and the run fails.

A red check stops everything: nothing is migrated or deployed. A newer push cancels an older run's
checks, never a switch in progress. Pushes that only touch `plan/`, `docs/` or `*.md` don't run it.
Pull requests run the checks and build only. Check a run: `gh run list --workflow deploy.yml`.

Migrations go out before the code that needs them, and a rollback puts old code on the new
schema, so each migration must work with the code before it (expand → contract): add a column or
table in one push; drop or rename one only a push after no deployed code reads it.

### Deploy from a PC

When Actions can't run (the private repo's 2,000 free minutes ran out on 2026-11-16; they reset at
the start of the month), deploy main from Harel's Windows PC. It worked on 2026-11-17 for `a8e239a`.

1. Run `npm run lint`, `npm run typecheck` and `npm run test:db` locally, since the workflow's checks
   won't run. If `drizzle/` changed since the live release (`readlink /opt/orbitparts/current` on
   the server gives its sha), apply the new migrations to production first.
2. Copy only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from
   `/opt/orbitparts/shared/.env` over admin SSH into a temporary `build.env` outside the repo.
   Never print it, and delete it afterwards.
3. `git archive HEAD` → `src.tar`, then build on Linux in Docker (from PowerShell):
   `docker run --rm -v <dir>:/work node:22 bash /work/build.sh`. The script extracts the source,
   sources `build.env`, sets a dummy `DATABASE_URL=postgres://user:pass@localhost:5432/db`, runs
   `npm ci` and `npm run build`, and tars `.next/standalone` + `.next/static` + `public` into a
   `.tar.gz`. Don't build on Windows.
4. `scp` the bundle to `ubuntu@80.225.254.7:/tmp`, then
   `sudo install -o orbit -g orbit` it as `/opt/orbitparts/incoming/<full sha>.tar.gz`, then
   `ssh … "sudo -u orbit -H bash -s <sha>" < deploy/release.sh`. It rolls back by itself if
   `/api/ready` doesn't answer.

## Bring something back

- **One robot, system, manual part or inventory item deleted in the last 30 days:** Settings →
  Recently deleted → Bring back (admins). It returns with its history, versions, stock moves and
  links.
- **A bad AI run:** AI logs → Revert change (or `undo_batch` from Claude).
- **A whole area gone wrong:** Settings → Backups → Restore (admins) puts the inventory, the BOM or
  both back the way a nightly backup has them. A copy of how things are now is saved first, so a
  restore can be undone the same way. Rows added since the backup stay unless "Also remove what
  was added since" is ticked.

Those restores use the app's JSON backups: `backups/orbitparts-YYYY-MM-DD.json.gz` in R2, saved
by the daily keep-alive (06:00 UTC), kept `BACKUP_DAYS` days (`src/config/storage.ts`). They hold
only the BOM and inventory tables, read as one snapshot. Download one from Settings to keep your
own copy.

The **whole database** (every table: members, history, versions, comments, assembly steps,
design checks, …) is in the server's nightly `pg_dump` (`deploy/backup.sh`, timer
`orbitparts-backup.timer`, 01:30 UTC): `backups/sql/daily/YYYY-MM-DD.sql.gz` (14 newest days) and
`backups/sql/weekly/` (Sunday's, 8 newest weeks), plus `YYYY-MM-DD-auth.sql.gz` with the sign-in
accounts when Supabase allows reading them. Run it now: `sudo systemctl start orbitparts-backup`;
what it did: `journalctl -u orbitparts-backup -n 20`. (It replaced the GitHub "Nightly backup"
workflow, which never worked.) Installed on the live server on 2026-12-16 (the first dump was
1.9 MB). While the data was on Supabase (until 2026-12-24) it left out, to save traffic, the rows of the two cache tables, `onshape_cache`
and `model_snapshots` (created empty on a restore; they refill from Onshape on the next read, and
an old version's 3D is built again the first time someone opens it). Now everything is in it.

## Move the database

Moving the data from Supabase to Postgres on our own server, so page reads stop using Supabase's
5 GB of traffic a month (Harel, 2026-12-23). Supabase keeps signing people in either way. Rehearsed
2026-12-23 on live data: 75 tables and 25,408 rows identical, 28 MB, about 10 s of copying; a small
query took 0.1 ms instead of 2.4 ms. **Switched 2026-12-24** (76 tables, 25,403 rows identical, site
down about 10 s). The steps, for another move; from Git Bash, repo root, with
`S="ssh -i ~/.ssh/orbitparts_admin ubuntu@80.225.254.7"`:

1. Once per server: `$S "sudo bash -s" < deploy/database.sh`.
2. Deploy a release that has `src/db/home.ts`. `switch` refuses without it: an older Deploy workflow
   would migrate Supabase instead of the live database.
3. `$S "sudo install -m 755 /dev/stdin /opt/orbitparts/bin/backup" < deploy/backup.sh`
4. Optional: `$S "sudo bash -s rehearse" < deploy/move-db.sh` copies, compares and starts the live
   release on the copy, without touching the site (28 MB of Supabase traffic).
5. At a quiet moment: `$S "sudo bash -s switch" < deploy/move-db.sh`. The site stops while it copies
   and compares; anything wrong puts it back on Supabase by itself.
6. Check the site, `/api/cron/health`, then `$S "sudo systemctl start orbitparts-backup"`.

**Back to Supabase:** `$S "sudo bash -s back" < deploy/move-db.sh` copies everything changed since,
in one transaction, over Supabase's old copy. Keep that copy until the move has proved itself.

After the move: `DATABASE_URL` / `DIRECT_URL` are `127.0.0.1`, `SUPABASE_DIRECT_URL` is the old
address (its presence is what tells the app, backup and "Server env" that the data moved,
`src/db/home.ts`). Keep-alive asks Supabase one small query a day so it isn't paused, and the health
check also watches the server's disk and Supabase's sign-in. A psql: `sudo -u postgres psql orbitparts`.

**More frequent backups:** nightly is enough until the season starts (Harel, 2026-12-23). Then make
them hourly (the day's file is replaced each time, and `backups/sql/hourly/HH.sql.gz` keeps each UTC
hour's run for a day, so a bad edit still has the copy from the hour before); this is worth it only after the move, since each
backup reads the whole database:

```
printf '[Timer]\nOnCalendar=\nOnCalendar=hourly\n' | sudo install -D -m 644 /dev/stdin /etc/systemd/system/orbitparts-backup.timer.d/hourly.conf
sudo systemctl daemon-reload && sudo systemctl restart orbitparts-backup.timer
```

## Restore the database

**Drill (once a term, 10 minutes, on any PC with Docker):** proves the newest dump really restores.
Last done 2026-12-16 on Harel's PC: 1.9 MB dump, the restore itself 2 s, about 15 s with the
download and the container's start; every count matched the live database.

1. Cloudflare → R2 → `orbitbom` → `backups/sql/daily/` → download the newest `.sql.gz`.
2. In PowerShell, from the download folder (Postgres 17, the same version as Supabase; wait a
   few seconds after the first line):

   ```
   docker run -d --name drill -e POSTGRES_PASSWORD=postgres postgres:17
   docker exec drill psql -U postgres -c "drop schema public cascade"
   docker cp 2026-11-14.sql.gz drill:/d.sql.gz
   docker exec drill sh -c "gzip -dc /d.sql.gz > /d.sql && psql -U postgres -q -v ON_ERROR_STOP=1 -f /d.sql > /dev/null; echo psql_exit=`$?"
   docker exec drill psql -U postgres -c "select (select count(*) from parts) parts, (select count(*) from inventory_items) items, (select count(*) from members) members, (select count(*) from part_history) history, (select count(*) from drizzle.__drizzle_migrations) migrations"
   docker rm -f drill
   ```

   The dump creates schema `public` itself, hence the drop. It passes when the restore prints
   `psql_exit=0` and no error, and the counts look like the live site's. The dump starts with
   `\restrict` (pg_dump 17.6 and later), so restore with psql 17.6 or newer (`postgres:17` is).

**For real (Supabase project lost or broken):**

1. A new free Supabase project (Mumbai), Google sign-in set up again (`docs/setup.md` §1–2).
2. With its session pooler string (port 5432) as `$NEW`, from that Docker container or any psql
   17: `psql "$NEW" -c "drop schema public cascade"`, then
   `gzip -dc YYYY-MM-DD.sql.gz | psql "$NEW" -v ON_ERROR_STOP=1`. Then, if there is one,
   `gzip -dc YYYY-MM-DD-auth.sql.gz | psql "$NEW"` (otherwise members sign in again with Google
   and an admin re-links them).
3. Update the GitHub secrets `PRODUCTION_DIRECT_URL` (ending in `?sslmode=require`), `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, run Actions → "Server env", then Actions → "Deploy"
   (the public values are baked into the build).

**After the move, server lost:** a new VM (`deploy/setup.sh`, `deploy/database.sh`, secrets, Deploy),
then with the newest dump on it, as `orbit`: drop and recreate database `orbitparts` the way
`new_db` in `deploy/move-db.sh` does (same sorting as Supabase), `gzip -dc <file> | psql "$URL" -1 -v
ON_ERROR_STOP=1`, and set `DATABASE_URL`, `DIRECT_URL` and `SUPABASE_DIRECT_URL`. `move-db.sh rehearse
<file>` checks that a dump restores and that the live release runs on it, without touching the site.

## Alerts

Two free UptimeRobot monitors email when something's wrong (Harel's account at uptimerobot.com,
free plan, nothing installed):

- `https://orbitparts.duckdns.org/login`: the site is up.
- `https://orbitparts.duckdns.org/api/cron/health`: answers 503 when the database is down or above
  80% of its 500 MB (5 GB on our own server, which also adds `disk` and `signIn`), migrations don't match the live code, or the newest SQL or JSON backup is
  older than 26 h. The answer names the failing checks (`{"ok":false,"failing":["sqlBackup"]}`)
  and nothing else. Details, on the server:
  `curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/health`
  (the old audit key now goes in an `X-Health-Key` header, not `?key=`).

Setting them up: uptimerobot.com → sign up (free) → **New monitor** → type **HTTP(s)**, URL as
above, interval 5 minutes, alert contact your email → **Create**. Do it for both URLs. The health
one is red until the first nightly backup has run.

Keep-alive answers 500 when any of its steps failed, so its timer shows in
`systemctl --failed`; so does the backup timer. Either way the health monitor turns red within a
day (a backup older than 26 h).

## Supabase paused

If the keep-alive cron was off for 7 days, Supabase pauses the project. Restore it from the
Supabase dashboard, then check the timer on the server: `systemctl list-timers orbitparts-keep-alive`.

## The server

- Set up once with `deploy/setup.sh` (Node, Caddy for HTTPS, the `orbitparts` service, the daily
  keep-alive and nightly backup timers, pg_dump 17 and rclone, user `orbit` that GitHub deploys
  as); running it again adds what's new and keeps the rest. Secrets: `/opt/orbitparts/shared/.env`
  (set one with `printf '%s' "$VALUE" | sudo -u orbit /opt/orbitparts/bin/set-env KEY`, then
  `sudo systemctl restart orbitparts`). A new server: `deploy/setup.sh`, then
  `bash deploy/enter-secrets.sh <ip>` from Git Bash (GitHub deploy secrets + each service's key,
  typed hidden), then Actions → "Server env" (database URL from `PRODUCTION_DIRECT_URL`) and
  Actions → "Deploy". `CRON_SECRET`, `MCP_SECRET` and `ONSHAPE_TOKEN_KEY` are just random
  (`set-env KEY --generate`); a new `ONSHAPE_TOKEN_KEY` makes everyone connect Onshape again.
  `PUSH_VAPID_SECRET` is random too (`set-env PUSH_VAPID_SECRET --generate`): the Web Push key pair
  is derived from it (`src/lib/push/vapid.ts`), so nothing goes into GitHub; a new one makes every
  device turn notifications on again in Profile. Without it notifications are off.
- Database URLs (`DATABASE_URL`, `DIRECT_URL` in `.env`, and the `PRODUCTION_DIRECT_URL` secret
  they come from) end in `?sslmode=require`, so every connection to Supabase is TLS (2026-12-16).
  The app turns that into TLS itself (`src/db/index.ts`); the Deploy workflow's migrate step adds
  `uselibpqcompat=true` for node-postgres; pg_dump reads it as is.
- Caddy (`/etc/caddy/Caddyfile`, written by `deploy/setup.sh`) holds requests for up to 20 s while
  Node restarts (`lb_try_duration 20s`, `lb_try_interval 250ms`), so a deploy's restart shows no
  502s. Check a change with `caddy validate --config /etc/caddy/Caddyfile`, then
  `sudo systemctl reload caddy`.
- Kernel updates: unattended-upgrades installs them but never reboots. When
  `/var/run/reboot-required` exists, reboot at night (`sudo shutdown -r 23:00`, UTC = 01:00 in
  Israel; the site has no users then), then check `systemctl --failed`,
  `systemctl list-timers 'orbitparts-*'` and `/api/cron/health`.
- Address: https://orbitparts.duckdns.org (DuckDNS points it at the server's IP).
- Logs: `journalctl -u orbitparts -f`. Status: `systemctl status orbitparts caddy`.
- Roll back by hand: `ls -t /opt/orbitparts/releases` (three newest kept, named `<sha>.<time>`),
  `ln -sfn /opt/orbitparts/releases/<folder> /opt/orbitparts/current && sudo systemctl restart orbitparts`.
- Timers: `systemctl list-timers 'orbitparts-*'`. There is no Vercel any more (`vercel.json` is
  gone); the old Vercel project must stay disconnected, since it held production secrets and would
  run keep-alive a second time.
- Deploy again without a push: Actions → Deploy → Run workflow.

## Onshape calls

Profile shows the team's calls today and this year. Limits are in `src/config/onshapeBudget.ts`
(set `YEAR_STARTS` to the allowance's renewal date). Automatic thumbnails and previews stop first.

## Tutorial videos

The help pages' step videos (plan/tutorials.md) are recorded by script against the **local** site,
never production. Everything is in `scripts/tutorials/`.

1. Local Supabase and `npm run dev` running (README "Local development"; `.env.local` with the Dev
   sign-in). Once per checkout: `npm run tutorials:setup` (an H.264 ffmpeg, not saved to
   package.json so Deploy doesn't download it) and, if Playwright's Chromium isn't on the PC,
   `npx playwright-core install chromium`.
2. `npm run tutorials:seed` wipes and re-makes the demo data ("Demo Bot", its 5 systems and 40
   parts, 40 inventory items, 4 shop map zones, 7 members, batches, carts, comments, assembly
   steps). It only runs against a database on this machine and only touches rows whose id starts
   with `de30de30-`, so anything else in the local database stays. `-- --wipe` only removes them.
3. `npm run tutorials:record -- <slug> | all` runs `record/<slug>.ts` (seeding first; `--no-seed`,
   `--only <n>`, `--keep` keeps the raw frames, `TUTORIALS_DEBUG=1` prints the timeline) and writes
   `out/<slug>/<n>.mp4` + `.jpg`, `out/manifest.json` and `src/content/tutorials/videos.json` (a
   step shows its video only once it's listed there; in local dev it plays straight from `out/`).
   A failed clip leaves `out/failed-<slug>-<n>.png`. Write a script from the tutorial step's `shot`
   note ("PC." / "Phone." = viewport, where it starts = `start`, each click or typing = one call);
   the API is in `api.ts`. Steps whose shot starts with "onshape:" aren't recorded here.
4. Hand-made clips (Onshape, from the Claude in Chrome prompts) go in
   `scripts/tutorials/clips/<slug>/<n>.gif|webm|mp4|mov` (a `<n>.jpg|png` beside it = its poster).
   `npm run tutorials:manifest` converts them to the same MP4 + poster in `out/` and updates
   `videos.json` (recording and upload run it too; `-- --prune` drops entries with no file in `out/`).
5. `npm run tutorials:upload -- --dry-run` lists what would go to R2 (`tutorials/<slug>/<n>.mp4|jpg`);
   without `--dry-run` it sends new and changed files (same MD5 = skipped; never deletes). It needs
   the real R2 keys in the shell or in `.env.tutorials` (git-ignored), so Harel runs it. Commit the
   updated `videos.json` with it.

`out/`, `clips/` and the seed's zone pictures (`public/tutorials-demo/`) are git-ignored.
