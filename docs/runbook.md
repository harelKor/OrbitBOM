# Runbook

## Deploy

Pushing to `main` deploys to the team's own server, an Oracle Cloud Always Free VM in Mumbai
(Vercel Hobby's CPU allowance ran out and paused the site in November 2026). The "Deploy" GitHub
Action (`.github/workflows/deploy.yml`) is one ordered pipeline:

1. lint, typecheck and every test (database ones included, on a Postgres 17 service), then
   `next build` once;
2. upload the bundle to the server, then apply any migration production doesn't have yet, through
   an SSH tunnel to the server's own database. Before a migration it saves a copy of the database
   to R2 (`backups/sql/before/<time>-<commit>.sql.gz`, 20 newest kept); if that fails, nothing is
   migrated or deployed. A server with no data yet, or still pointing at Supabase's old copy, is
   refused: load a backup first ("A new server");
3. switch the server over (`deploy/release.sh`): a new folder per release, then wait for
   `/api/ready` (database answers, every migration the code needs applied). If it doesn't come up
   in 90 s, the release that was live comes back and the run fails. The bundle carries
   `deploy/backup.sh`, which the backup timers run from the live release ("The server");
4. "Server setup up to date?": a warning (never a failure) when what only `deploy/setup.sh` installs
   is behind the repo: its `SETUP_VERSION`, or the server's copies of `set-env.sh` / `move-db.sh`.
   Then run setup again ("The server").

A red check stops everything: nothing is migrated or deployed. A newer push cancels an older run's
checks, never a switch in progress. Pushes that only touch `plan/`, `docs/` or `*.md` don't run it.
Pull requests run the checks and build only. Check a run: `gh run list --workflow deploy.yml`.

Migrations go out before the code that needs them, and a rollback puts old code on the new
schema, so each migration must work with the code before it (expand → contract): add a column or
table in one push; drop or rename one only a push after no deployed code reads it.

### Deploy from a PC

When Actions can't run (the 2,000 free minutes of a private repo ran out on 2026-11-16; the repo is
public now, where they're free), deploy main from Harel's Windows PC. It worked on 2026-11-17 for `a8e239a`.

1. Run `npm run lint`, `npm run typecheck` and `npm run test:db` locally, since the workflow's checks
   won't run. If `drizzle/` changed since the live release (`readlink /opt/orbitparts/current` on
   the server gives its sha), apply the new migrations first, from Git Bash in the repo root. The
   database answers only on the server, so this goes through a tunnel, after a copy (the address
   holds a password: it stays in the variable, never printed):

   ```
   A="-i $HOME/.ssh/orbitparts_admin ubuntu@80.225.254.7"
   ssh $A "sudo -u orbit bash -s before pc" < deploy/backup.sh     # must end in "backup saved"
   ssh -f -N -o ExitOnForwardFailure=yes -L 127.0.0.1:54330:127.0.0.1:5432 $A
   export DIRECT_URL="$(ssh $A "sudo sed -n 's/^DIRECT_URL=//p' /opt/orbitparts/shared/.env" | sed 's#@127.0.0.1:5432/#@127.0.0.1:54330/#')"
   node scripts/pending-migrations.mjs     # what will be applied
   npm run db:migrate
   node scripts/pending-migrations.mjs     # nothing left
   unset DIRECT_URL                        # and close this window: the tunnel ends with it, or with a restart
   ```
2. Copy only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from
   `/opt/orbitparts/shared/.env` over admin SSH into a temporary `build.env` outside the repo.
   Never print it, and delete it afterwards.
3. `git archive HEAD` → `src.tar`, then build on Linux in Docker (from PowerShell):
   `docker run --rm -v <dir>:/work node:22 bash /work/build.sh`. The script extracts the source,
   sources `build.env`, sets a dummy `DATABASE_URL=postgres://user:pass@localhost:5432/db` and
   `GITHUB_SHA=<full sha>` (it names the build: without it, pages left open stop working), runs
   `npm ci` and `npm run build`, and tars `.next/standalone` + `.next/static` + `public`, plus
   `deploy/backup.sh` as `deploy/backup.sh` (the backup timers run that copy), into a `.tar.gz`.
   Don't build on Windows.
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
accounts when Supabase allows reading them. Two more folders beside them: `before/` (a copy from
right before each deploy that had migrations, 20 kept) and, in the season, `hourly/` ("Hourly
backups" below). To put one back: "Restore the database". Run the nightly one now: `sudo systemctl start orbitparts-backup`;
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
3. The setup of "The server" again, so the backup timers run the live release's `deploy/backup.sh`
   (before 2026-12-30 this step installed the script by hand).
4. Optional: `$S "sudo bash -s rehearse" < deploy/move-db.sh` copies, compares and starts the live
   release on the copy, without touching the site (28 MB of Supabase traffic).
5. At a quiet moment: `$S "sudo bash -s switch" < deploy/move-db.sh`. The site stops while it copies
   and compares; anything wrong puts it back on Supabase by itself.
6. Check the site, `/api/cron/health`, then `$S "sudo systemctl start orbitparts-backup"`.

**Back to Supabase:** `$S "sudo bash -s back" < deploy/move-db.sh` copies everything changed since,
in one transaction, over Supabase's old copy. This is the only way to make Supabase the live database
again: Deploy and "Server env" refuse a server that merely points at it. Keep that copy until the move has proved itself.

After the move: `DATABASE_URL` / `DIRECT_URL` are `127.0.0.1`, `SUPABASE_DIRECT_URL` is the old
address (its presence is what tells the app, backup and "Server env" that the data moved,
`src/db/home.ts`). Keep-alive asks Supabase one small query a day so it isn't paused, and the health
check also watches the server's disk and Supabase's sign-in. A psql: `sudo -u postgres psql orbitparts`.

### Hourly backups

Nightly is enough until the season starts (Harel, 2026-12-23). Then turn on the hourly timer, which
`deploy/setup.sh` installs but leaves off. First check the last Deploy run's "Server setup up to
date?" step has no warning (else run setup again): the hourly kind needs the backup launcher
(setup version 2), which runs the live release's `deploy/backup.sh`; a script installed by hand
before that may not know the hourly kind's own file names. Each copy is its own file,
`backups/sql/hourly/YYYY-MM-DDTHHMM.sql.gz` (UTC), and the 48 newest are kept, so an hour before a
mistake is still there; the nightly and weekly ones go on as before.

```
$S "sudo systemctl enable --now orbitparts-backup-hourly.timer && sudo systemctl start orbitparts-backup-hourly"
$S "systemctl list-timers 'orbitparts-*'; journalctl -u orbitparts-backup-hourly -n 5 --no-pager"
```

While it's on, `/api/cron/health` also turns red (`hourlyBackup`) when the newest is over 3 h old. Off
again after the season: `$S "sudo systemctl disable --now orbitparts-backup-hourly.timer"`.

## Restore the database

**Weekly drill, on the server (2026-12-30):** `orbitparts-drill.timer`, Sunday 02:30 UTC, an hour after
the nightly backup, runs `/opt/orbitparts/bin/move-db drill` (root's copy of `deploy/move-db.sh`,
installed by setup). It downloads the newest `daily/` dump, loads it in one transaction into a scratch
database `orbitparts_drill` beside the live one, checks it holds members and at least 90% of the live
database's rows (exact counts, table by table), then drops the scratch copy. It never touches the live
database or the site. The verdict goes to `/opt/orbitparts/shared/drill.json`, which
`/api/cron/health` reads as `restoreDrill` (red when it failed or is over 8.5 days old). Run it now:
`$S "sudo systemctl start orbitparts-drill"`; what it did: `$S "journalctl -u orbitparts-drill -n 20 --no-pager"`.
Another backup: `$S "sudo /opt/orbitparts/bin/move-db drill daily/2027-01-09.sql.gz"` (names from `list`).
The deeper `rehearse <file>` (below, "Move the database") also starts the live release on the copy.

**By hand (once a term, 10 minutes, on any PC with Docker):** proves the newest dump really restores
away from the server too.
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

### Go back to a backup

For when the data itself is wrong and the app's own ways back ("Bring something back") aren't enough.
It takes back everyone's work since that copy. From Git Bash, repo root:

```
S="ssh -i $HOME/.ssh/orbitparts_admin ubuntu@80.225.254.7"
$S "sudo bash -s list" < deploy/move-db.sh
$S "sudo bash -s restore before/2027-01-09T141500-abc123.sql.gz --replace" < deploy/move-db.sh
```

`restore` takes a name from the list, or `latest`. It downloads the copy with the server's own R2
settings, loads and checks it beside the live database, and only then stops the site for a few
seconds to swap them. Without `--replace` it refuses a live database that holds data. The database it
replaces stays on the server as `orbitparts_old_<time>` (it prints how to remove it), and if the site
doesn't come up everything is put back.

When it says the copy lacks the newest migrations, Actions → Deploy applies them. **If one of them is
what damaged the data, don't run Deploy as it is**: it would do the same to the restored copy. Fix or
remove that migration in git first; pushing that deploys it.

### A new server

The server is gone, or the site moves to another one. The order matters: **data before Deploy, the
address last**, so nobody can work on a site with old or no data. Needs the PC with the admin and
deploy keys (`~/.ssh/orbitparts_admin`, `~/.ssh/orbitparts_deploy`). About an hour.

1. A free Ubuntu 24.04 VM with ports 80 and 443 open (`docs/setup.md` §3), then in Git Bash, repo
   root. The host's key is new, so ssh asks once: `yes`.

   ```
   IP=<the new server's IP>
   S="ssh -i $HOME/.ssh/orbitparts_admin ubuntu@$IP"
   $S "sudo SET_ENV_SCRIPT=$(base64 -w0 deploy/set-env.sh) BACKUP_SCRIPT=$(base64 -w0 deploy/backup.sh) MOVE_DB_SCRIPT=$(base64 -w0 deploy/move-db.sh) bash -s orbitparts.duckdns.org '$(cat ~/.ssh/orbitparts_deploy.pub)'" < deploy/setup.sh
   ```

2. The settings and secrets, from the copy kept off the server ("The server", `.env`), then Postgres:

   ```
   bash deploy/env-copy.sh put $IP <orbitparts-env-….enc>
   $S "sudo bash -s" < deploy/database.sh
   ```

   No copy? `$S "sudo bash -s" < deploy/database.sh`, then `bash deploy/enter-secrets.sh $IP` asks for
   each service's key and makes the app's own secrets new (everyone connects Onshape and turns
   notifications on again).
3. GitHub deploys to the new server from now on (`enter-secrets.sh` without key names did this):

   ```
   GH="/c/Program Files/GitHub CLI/gh"
   "$GH" secret set DEPLOY_HOST --body "$IP"
   ssh-keyscan -t ed25519,ecdsa,rsa $IP 2>/dev/null | "$GH" secret set DEPLOY_KNOWN_HOSTS
   ```

4. Actions → "Server env" → Run workflow, the box left off: Supabase's address, for sign-in only. (A
   kept copy already has it; running it again is harmless.)
5. The data, from the newest backup. If the old server still answers, first stop its site and take
   one more there, so nothing done since is lost: `sudo systemctl stop orbitparts && sudo systemctl start orbitparts-backup`.

   ```
   $S "sudo bash -s list" < deploy/move-db.sh
   $S "sudo bash -s restore latest" < deploy/move-db.sh
   ```

6. Actions → Deploy → Run workflow. It refuses if step 5 was skipped.
7. Check it before anyone sees it: `$S "curl -s http://127.0.0.1:3000/api/ready"` says `"ready":true`,
   and `$S "sudo -u postgres psql orbitparts -c 'select max(at) from part_history'"` shows a time
   just before the backup.
8. Only now duckdns.org → `orbitparts` → the new IP → update. Caddy gets the HTTPS certificate by
   itself within a few minutes (`$S "sudo systemctl restart caddy"` if it doesn't). Open the site and
   `/api/cron/health`.
9. If the old server still runs, stop its site, so its timers don't write backups of old data over the
   new ones: `sudo systemctl disable --now orbitparts orbitparts-backup.timer orbitparts-backup-hourly.timer orbitparts-keep-alive.timer orbitparts-evening.timer orbitparts-drill.timer`.
   Put the new IP in this file and `CLAUDE.md`.

**Practise it** once before the season on the spare VM (below): with its timers off (they'd save its
copy over the live site's backups), only `database.sh`, step 5 and step 7. Nothing about the live
site changes.

### The spare VM

`orbitparts-micro` (`CLAUDE.md`, Hosting) was set up while the data was on Supabase. As it is, it would
show the copy left there on 2026-12-24 and take people's work into it, so **never just point DuckDNS
at it**, and its timers stay off until it's the live one. To use it, treat it as a new server from
step 2's `database.sh` on (it has settings of its own; `database.sh` sizes Postgres for its 1 GB): `database.sh`, step 3, step 5, steps 6 to 9, and turn its
timers on (`sudo systemctl enable --now orbitparts orbitparts-backup.timer orbitparts-keep-alive.timer orbitparts-evening.timer`).
Step 4 comes after step 5 there. If a secret changed since November, enter it again
(`bash deploy/enter-secrets.sh <ip> KEY…`).

### Supabase project lost

The data isn't there any more: only who can sign in.

1. A new free Supabase project (Mumbai), Google sign-in set up again (`docs/setup.md` §1–2).
2. The accounts, so everyone keeps theirs: download the newest `…-auth.sql.gz` from R2
   `backups/sql/daily/`, and with the new project's session pooler string (port 5432) as `$NEW`:
   `gzip -dc YYYY-MM-DD-auth.sql.gz | psql "$NEW"` (psql 17). Without it everyone gets a new account
   at the next sign-in and has to be matched to their member again.
3. GitHub secret `PRODUCTION_DIRECT_URL` = that string ending in `?sslmode=require`, then Actions →
   "Server env" (box off).
4. The two public values, on the server and in GitHub (they're baked into the build):
   `bash deploy/enter-secrets.sh <ip>`, Enter on everything but the `NEXT_PUBLIC_…` ones. Then Actions →
   Deploy.

## Alerts

Two free UptimeRobot monitors email when something's wrong (Harel's account at uptimerobot.com,
free plan, nothing installed):

- `https://orbitparts.duckdns.org/login`: the site is up.
- `https://orbitparts.duckdns.org/api/cron/health`: answers 503 when the database is down or above
  80% of its 500 MB (5 GB on our own server, which also adds `disk` and `signIn`), migrations don't match the live code, or the newest SQL or JSON backup is
  older than 26 h (3 h for the hourly ones while they're on). Also when the newest nightly (or hourly)
  dump is under half the size of the one before it (`sqlBackup` says both sizes: an emptied or cut
  database still dumps "complete"; after a big clean-up it clears itself the next night), and when
  the weekly restore drill failed or hasn't run for 8.5 days (`restoreDrill`, while its timer is on). The answer names the failing checks (`{"ok":false,"failing":["sqlBackup"]}`)
  and nothing else. Details, on the server:
  `curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/health`
  (the old audit key now goes in an `X-Health-Key` header, not `?key=`).

Setting them up: uptimerobot.com → sign up (free) → **New monitor** → type **HTTP(s)**, URL as
above, interval 5 minutes, alert contact your email → **Create**. Do it for both URLs. The health
one is red until the first nightly backup has run.

Keep-alive answers 500 when any of its steps failed, so its timer shows in
`systemctl --failed`; so does the backup timer. Either way the health monitor turns red within a
day (a backup older than 26 h).

## Something is down

- **The site doesn't open at all:** Oracle stops free VMs that look idle. cloud.oracle.com → Compute →
  Instances → `orbitparts` → Start; everything comes up by itself in a few minutes, and a backup
  missed meanwhile runs then. Still down: `systemctl status orbitparts caddy postgresql@17-main`.
- **"Sign-in is down":** Supabase isn't answering. People already signed in keep working until their
  hour-long session needs renewing, then see that page (or their saved copy) instead of being
  signed out; it ends by itself when Supabase is back (status.supabase.com). After a deploy or
  restart during the outage everyone sees it at once.
- **Supabase paused** (keep-alive was off for 7 days): Restore it from the Supabase dashboard, then
  check the timer: `systemctl list-timers orbitparts-keep-alive`.
- **Disk nearly full** (`disk` in the health answer): `df -h /`, then what is safe to remove: databases
  a restore left (`sudo -u postgres psql -l`, only `orbitparts_old_…`: `sudo -u postgres dropdb <name>`),
  old logs (`sudo journalctl --vacuum-size=200M`), package leftovers (`sudo apt-get clean`).
- **R2 keys lost or leaked:** Cloudflare → R2 → Manage API tokens → a new one (Object Read & Write,
  bucket `orbitbom`), `bash deploy/enter-secrets.sh <ip> R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY`, delete
  the old token, and save a new copy of `.env` (below).
- **DuckDNS down:** nothing to do on our side; the site is back when it is.

## The server

- Set up once with `deploy/setup.sh` (Node, Caddy for HTTPS, the `orbitparts` service, the daily
  keep-alive and nightly backup timers, the evening notifications (19:00 in Israel), the weekly restore drill, pg_dump 17 and rclone, user `orbit`
  that GitHub deploys as); running it again adds what's new and keeps the rest. Run it again (the
  command in "A new server", step 1, with the live IP: it keeps the settings and doesn't restart the
  site) when a Deploy run warns "the server's setup is behind the repo". Secrets: `/opt/orbitparts/shared/.env`
  (set one with `printf '%s' "$VALUE" | sudo -u orbit /opt/orbitparts/bin/set-env KEY`, then
  `sudo systemctl restart orbitparts`). Setting up another one: "A new server" above. `CRON_SECRET`, `MCP_SECRET` and `ONSHAPE_TOKEN_KEY` are just random
  (`set-env KEY --generate`); a new `ONSHAPE_TOKEN_KEY` makes everyone connect Onshape again.
  `PUSH_VAPID_SECRET` is random too (`set-env PUSH_VAPID_SECRET --generate`): the Web Push key pair
  is derived from it (`src/lib/push/vapid.ts`), so nothing goes into GitHub; a new one makes every
  device turn notifications on again in Profile. Without it notifications are off.
- **A copy of `.env` off the server** (Harel does this himself; nobody else sees the values): it's the
  only place the secrets are, so without a copy a lost server means new keys from every service. In
  Git Bash, repo root: `bash deploy/env-copy.sh save 80.225.254.7`. It asks for a passphrase (nothing
  shows while typing), saves the encrypted `orbitparts-env-<date>.enc` in the home folder, checks it
  against the server and prints only the names. The file goes in the team's Drive, the passphrase in
  a password manager: not in the same place, and in no chat. Do it again whenever a secret changes.
- Supabase's address (`SUPABASE_DIRECT_URL` in `.env`, from the secret `PRODUCTION_DIRECT_URL`) ends
  in `?sslmode=require`, so every connection to Supabase is TLS (2026-12-16).
  The app turns that into TLS itself (`src/db/index.ts`); the Deploy workflow's migrate step adds
  `uselibpqcompat=true` for node-postgres; pg_dump reads it as is.
- Caddy (`/etc/caddy/Caddyfile`, written by `deploy/setup.sh`) holds requests for up to 30 s while
  Node restarts (`lb_try_duration 30s`, `lb_try_interval 250ms`), and the old one gets 20 s to finish
  what it was doing (`TimeoutStopSec`), so a deploy's restart shows no 502s. Check a change with `caddy validate --config /etc/caddy/Caddyfile`, then
  `sudo systemctl reload caddy`.
- **Updates, once a month, at night** (Postgres, Caddy and Node come from their own sources, which
  Ubuntu's automatic updates don't cover): a backup, the updates, a restart; the site is away for about
  a minute. Then check `/api/cron/health`.

  ```
  $S "sudo systemctl start orbitparts-backup && sudo apt-get update && sudo DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confold upgrade && sudo reboot"
  ```

- Kernel updates: unattended-upgrades installs them but never reboots. When
  `/var/run/reboot-required` exists, reboot at night (`sudo shutdown -r 23:00`, UTC = 01:00 in
  Israel; the site has no users then), then check `systemctl --failed`,
  `systemctl list-timers 'orbitparts-*'` and `/api/cron/health`.
- Address: https://orbitparts.duckdns.org (DuckDNS points it at the server's IP).
- Logs: `journalctl -u orbitparts -f`. Status: `systemctl status orbitparts caddy`.
- Roll back by hand: `ls -t /opt/orbitparts/releases` (three newest kept, named `<sha>.<time>`),
  `ln -sfn /opt/orbitparts/releases/<folder> /opt/orbitparts/current && sudo systemctl restart orbitparts`.
- `deploy/backup.sh` goes out with every deploy: the timers run `/opt/orbitparts/bin/backup`, which
  runs the live release's `deploy/backup.sh` as `orbit` (falling back on `bin/backup-setup`, the copy
  setup installed, for a release from before 2026-12-30), so a rollback takes the script back too.
  Everything else setup installs (units, timers, sudoers, `bin/set-env`, `bin/move-db`) changes only
  when setup runs again; Deploy's "Server setup up to date?" step warns while it's behind, and the
  full `/api/cron/health` report's `server` says which release and backup script run and the setup version.
- Timers: `systemctl list-timers 'orbitparts-*'`. A run missed while the server was off starts at boot,
  and a failed one is tried again (backup: 5 times, a minute apart; keep-alive: 3 times, 10 minutes). There is no Vercel any more (`vercel.json` is
  gone); the old Vercel project must stay disconnected, since it held production secrets and would
  run keep-alive a second time.
- Deploy again without a push: Actions → Deploy → Run workflow.

## Onshape calls

Profile shows the team's calls today and this year. Limits are in `src/config/onshapeBudget.ts`:
`YEARLY_CALLS`, `RENEWS_ON` (the allowance's renewal date, month-day), the season's weights (`SEASON`),
the most one day may take when unused days roll forward (`MOST_A_DAY`) and the calls kept for updates
from 1 March (`PROTECTED_CALLS`). Automatic thumbnails and previews stop first. When Onshape answers
402 the app stops calling it, tries again after an hour, logs `onshape answered 402` and notifies admins.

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
