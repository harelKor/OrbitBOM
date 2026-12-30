#!/usr/bin/env bash
# Full database backups (safety net, 2026-11-14): the app's own JSON backup holds only the BOM and
# inventory. Shipped in every release (the Deploy workflow puts it in the bundle as deploy/backup.sh)
# and run from there by deploy/setup.sh's timers through /opt/orbitparts/bin/backup, as user orbit
# with /opt/orbitparts/shared/.env (DIRECT_URL = the live database, R2_* = the bucket;
# SUPABASE_DIRECT_URL = Supabase, once deploy/move-db.sh has moved the data to our own server). So
# the copy that runs is always the live release's: a change here is live with the next deploy.
# Run by hand: sudo systemctl start orbitparts-backup; see what it did: journalctl -u orbitparts-backup
#
#   backup                  nightly, orbitparts-backup.timer. Run again, the day's file is replaced.
#     backups/sql/daily/YYYY-MM-DD.sql.gz        public + drizzle schemas, plain SQL (psql restores it)
#     backups/sql/daily/YYYY-MM-DD-auth.sql.gz   auth.users / auth.identities rows, best effort
#     backups/sql/weekly/…                       Sunday's files again
#   backup hourly           in the season (docs/runbook.md, "Hourly backups")
#     backups/sql/hourly/YYYY-MM-DDTHHMM.sql.gz  each a file of its own: a mistake made at 16:00 is in
#                                                the 17:00 copy, so the 15:00 one must still be there
#   backup before <label>   run by the Deploy workflow right before new migrations (OPS2-5)
#     backups/sql/before/YYYY-MM-DDTHHMMSS-<label>.sql.gz
#
# Times are UTC. Keeps the 14 newest days, the 8 newest weeks, 48 hourly files and 20 from before
# migrations (a few MB each, far inside R2's free 10 GB).
# Bringing one back: docs/runbook.md → "Restore the database".
set -euo pipefail
# In braces: sent through `bash -s`, bash reads all of it from stdin before a command in it can.
{
KIND="${1:-daily}"
LABEL="$(printf '%s' "${2:-}" | tr -cd 'A-Za-z0-9._-' | cut -c1-40)"
case "$KIND" in
  daily|hourly) ;;
  before) : "${LABEL:?usage: backup before <label>}" ;;
  *) echo "usage: backup [hourly | before <label>]" >&2; exit 1 ;;
esac

# systemd hands the settings over; over SSH they're read here, literally (no $ expansion).
ENVFILE=/opt/orbitparts/shared/.env
if [ -z "${DIRECT_URL:-}" ] && [ -r "$ENVFILE" ]; then
  while IFS= read -r line; do case "$line" in DIRECT_URL=*|SUPABASE_DIRECT_URL=*|R2_*=*) export "${line%%=*}"="${line#*=}" ;; esac; done < "$ENVFILE"
fi
: "${DIRECT_URL:?DIRECT_URL is not set in /opt/orbitparts/shared/.env}"
: "${R2_BUCKET:?R2_BUCKET is not set}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}"
KEEP_DAILY=14
KEEP_WEEKLY=8
KEEP_HOURLY=48
KEEP_BEFORE=20
# pg_dump must be at least the server's major version: Supabase runs Postgres 17 and Ubuntu
# 24.04 ships 16, so setup.sh installs 17 from apt.postgresql.org. When the database moves to 18 the
# dump fails loudly (version mismatch) and /api/cron/health turns red: install postgresql-client-18.
PG_DUMP=/usr/lib/postgresql/17/bin/pg_dump

# rclone reads its R2 settings from the environment (no config file holding the key).
# NO_HEAD: after each upload Ubuntu's rclone 1.60 reads the object back with ?versionId=, which R2
# answers 501 (the upload itself had worked; 2026-12-16). The upload sends Content-MD5, so R2
# still checks the bytes.
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true RCLONE_CONFIG_R2_NO_HEAD=true
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID:?}.r2.cloudflarestorage.com}"
DEST="r2:$R2_BUCKET/backups/sql"

case "$KIND" in
  daily) NAME="$(date -u +%F)" ;;
  hourly) NAME="$(date -u +%FT%H%M)" ;;
  before) NAME="$(date -u +%FT%H%M%S)-$LABEL" ;;
esac
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# While the data is on Supabase, cache tables stay out, since they come back by themselves (egress,
# 5 GB a month free; 2026-12-16): onshape_cache refills on the next Onshape read, model_snapshots on the next look at a
# version (each one is a fixed Onshape version or microversion, read again from Onshape). Their
# tables are still created, empty.
SKIP=()
if [ -z "${SUPABASE_DIRECT_URL:-}" ]; then SKIP=(--exclude-table-data=public.onshape_cache --exclude-table-data=public.model_snapshots); fi
"$PG_DUMP" "$DIRECT_URL" --schema=public --schema=drizzle --no-owner --no-privileges "${SKIP[@]}" | gzip -9 > "$TMP/$NAME.sql.gz"
# A dump cut short (connection dropped) has no closing line; never upload that as a good copy.
zcat "$TMP/$NAME.sql.gz" | tail -n 5 | grep -q "PostgreSQL database dump complete" || { echo "dump is incomplete" >&2; exit 1; }
echo "database: $(du -h "$TMP/$NAME.sql.gz" | cut -f1)"

# Who can sign in: worth having after losing the Supabase project, but Supabase may refuse
# reading parts of auth, so a failure here doesn't fail the backup. Once a day is enough.
if [ "$KIND" != daily ]; then
  :
elif "$PG_DUMP" "${SUPABASE_DIRECT_URL:-$DIRECT_URL}" --data-only --table=auth.users --table=auth.identities --no-owner --no-privileges | gzip -9 > "$TMP/auth.part"; then
  mv "$TMP/auth.part" "$TMP/$NAME-auth.sql.gz"
  echo "auth: $(du -h "$TMP/$NAME-auth.sql.gz" | cut -f1)"
else
  echo "auth rows could not be dumped (the database dump is fine)" >&2
fi

rclone copy "$TMP" "$DEST/$KIND/" --include "*.sql.gz"
if [ "$KIND" = daily ] && [ "$(date -u +%u)" = 7 ]; then rclone copy "$TMP" "$DEST/weekly/" --include "*.sql.gz"; fi

# Keep the newest N days in a folder; every file of an older day goes.
prune_days() {
  local dir="$1" keep="$2" day
  { rclone lsf --files-only "$DEST/$dir/" | grep -oE '^[0-9]{4}-[0-9]{2}-[0-9]{2}' || true; } | sort -u | sort -r | tail -n +"$((keep + 1))" |
    while read -r day; do
      rclone delete "$DEST/$dir/" --include "$day*"
      echo "removed $dir/$day"
    done
}
# Keep the newest N files: their names start with the time, so they sort by it.
prune_files() {
  local dir="$1" keep="$2" file
  { rclone lsf --files-only "$DEST/$dir/" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]+.*\.sql\.gz$' || true; } | sort -r | tail -n +"$((keep + 1))" |
    while read -r file; do
      rclone deletefile "$DEST/$dir/$file"
      echo "removed $dir/$file"
    done
}
case "$KIND" in
  daily) prune_days daily "$KEEP_DAILY"; prune_days weekly "$KEEP_WEEKLY" ;;
  hourly) prune_files hourly "$KEEP_HOURLY" ;;
  # The copy is safe by now: a failed clean-up mustn't stop the deploy that waits for it.
  before) prune_files before "$KEEP_BEFORE" || echo "older files could not be cleaned up" >&2 ;;
esac
echo "backup saved: backups/sql/$KIND/$NAME.sql.gz"
exit 0
}
