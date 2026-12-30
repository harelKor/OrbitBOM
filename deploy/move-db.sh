#!/usr/bin/env bash
# Moves the app's data between Supabase and Postgres on our own server (deploy/database.sh first).
# Supabase keeps signing people in either way. Runbook: docs/runbook.md → "Move the database".
# From a PC, repo root:
#   ssh ubuntu@<ip> "sudo bash -s <command>" < deploy/move-db.sh
#
#   rehearse        copy the live data into a scratch database, compare every table, start the live
#                   release on it at port 3100, then remove it. The site isn't touched.
#   rehearse <file> the same from a nightly backup (.sql.gz) on the server: no Supabase traffic
#   switch          stop the site, copy, compare, point the site at our server, start. Anything
#                   that goes wrong puts it back on Supabase, which is only read.
#   back            the other way, with everything changed since: replaces Supabase's copy.
#   list            the backups in R2, newest last
#   drill [name]    the weekly restore drill (orbitparts-drill.timer, run from the copy deploy/setup.sh
#                   installs as /opt/orbitparts/bin/move-db): the newest nightly backup, or <name> from
#                   list, loaded into a scratch database beside the live one, counted against it and
#                   removed. Never touches the live database or the site. The verdict goes to
#                   /opt/orbitparts/shared/drill.json, which /api/cron/health reads (restoreDrill).
#   restore <which> [--replace]
#                   make a backup the live database: after losing the server, or to go back to it.
#                   <which> is latest, a name from list (hourly/2027-01-09T1500.sql.gz) or a file on
#                   the server. It is loaded and checked beside the live database first; only then
#                   does the site stop. A live database that holds data is refused without --replace,
#                   and is kept, renamed orbitparts_old_<time>. Anything that goes wrong leaves things
#                   as they were.
set -euo pipefail
# In braces: bash reads all of it from stdin before a command in it can.
{
USAGE="usage: move-db.sh rehearse [file] | switch | back | list | drill [name] | restore <latest|name|file> [--replace]"
CMD="${1:?$USAGE}"
ROOT=/opt/orbitparts
ENVFILE="$ROOT/shared/.env"
BIN=/usr/lib/postgresql/17/bin
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
umask 077
TMP="$(mktemp -d)"
APP=""
RETRY=()
cleanup() {
  local job
  [ -z "$APP" ] || kill "$APP" 2>/dev/null || true
  # The retries idle_jobs put off: they run now, whatever happened in between.
  for job in "${RETRY[@]}"; do systemctl reset-failed "$job.service" 2>/dev/null || true; systemctl start --no-block "$job.service" || true; done
  rm -rf "$TMP"
}
trap cleanup EXIT
# A dropped SSH connection ends in the undo below, not half-way.
trap '' HUP PIPE

env_of() { sed -n "s/^$1=//p" "$ENVFILE"; }
set_env() { printf '%s' "$2" | sudo -u orbit "$ROOT/bin/set-env" "$1"; }
local_url() { env_of LOCAL_DATABASE_URL | sed -E "s#/[^/]*\$#/$1#"; }
as_pg() { (cd / && sudo -u postgres "$BIN/psql" -X -q -v ON_ERROR_STOP=1 "$@"); }
seconds() { echo "$1: $(($(date +%s) - T0)) s"; T0="$(date +%s)"; }

[ -n "$(env_of LOCAL_DATABASE_URL)" ] || { echo "run deploy/database.sh first" >&2; exit 1; }
MOVED="$(env_of SUPABASE_DIRECT_URL)"
SUPABASE="${MOVED:-$(env_of DIRECT_URL)}"
case "$CMD:$SUPABASE" in
  *supabase.com:5432/*|list:*|drill:*) ;;
  *) echo "no Supabase session pooler address in .env (sign-in needs it). On a new server run Actions → Server env first." >&2; exit 1 ;;
esac

# The backups in R2, with the server's own settings (as in deploy/backup.sh).
r2() {
  local key secret end
  key="$(env_of R2_ACCESS_KEY_ID)"; secret="$(env_of R2_SECRET_ACCESS_KEY)"; end="$(env_of R2_ENDPOINT)"
  if [ -z "$key" ] || [ -z "$secret" ] || [ -z "$(env_of R2_BUCKET)" ]; then echo "R2 settings are missing in .env: bash deploy/enter-secrets.sh <ip>" >&2; return 1; fi
  RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true \
    RCLONE_CONFIG_R2_ACCESS_KEY_ID="$key" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$secret" \
    RCLONE_CONFIG_R2_ENDPOINT="${end:-https://$(env_of R2_ACCOUNT_ID).r2.cloudflarestorage.com}" \
    rclone "$@"
}
backups_dir() { echo "r2:$(env_of R2_BUCKET)/backups/sql"; }
# "<time saved>;<name>;<bytes>", oldest first. By R2's own time: a daily file's name has only its day.
backups() { r2 lsf -R --files-only --use-server-modtime --format tps "$(backups_dir)" | { grep -E '\.sql\.gz;' || true; } | { grep -v -- '-auth\.sql\.gz;' || true; } | LC_ALL=C sort; }
exists() { [ -n "$(as_pg -Atc "select 1 from pg_database where datname = '$1'")" ]; }
rows_in() { fingerprint_sql | as_pg -At -d "$1" | awk -F'|' '{n += $2} END {print n + 0}'; }
# A job at work is waited for. One that failed and only waits for its next try (deploy/setup.sh: up to
# 10 minutes, and keep-alive fails every time while the site is broken) is put off until the end.
idle_jobs() {
  local job
  for job in orbitparts-backup orbitparts-backup-hourly orbitparts-keep-alive; do
    case "$(systemctl show -p ActiveState --value "$job.service"):$(systemctl show -p SubState --value "$job.service")" in
      activating:auto-restart*) systemctl stop "$job.service"; RETRY+=("$job") ;;
      activating:*|active:*) echo "$job is running, try again in a minute" >&2; return 1 ;;
    esac
  done
}

# Sorted in the shell (LC_ALL=C), as the two databases may order text differently.
# Every table's row count and a fingerprint of its rows, computed inside the database, so
# comparing two copies sends a few KB. Same settings on both sides, so the text is the same.
fingerprint_sql() {
  cat <<'SQL'
set datestyle = 'ISO, MDY'; set timezone = 'UTC'; set extra_float_digits = 1; set intervalstyle = 'postgres'; set bytea_output = 'hex';
select format('select %L, count(*), coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from %I.%I t;', n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'drizzle')
\gexec
SQL
}
# Indexes, constraints, triggers, functions, column defaults, row security and sequences.
schema_sql() {
  cat <<'SQL'
set search_path = '';
select 'index ' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','drizzle');
select 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(k.oid) from pg_constraint k join pg_namespace n on n.oid = k.connamespace where n.nspname in ('public','drizzle') and conrelid <> 0;
select 'trigger ' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not tgisinternal and n.nspname in ('public','drizzle');
select 'function ' || pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','drizzle');
select 'column ' || a.attrelid::regclass || ' ' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and n.nspname in ('public','drizzle');
select 'rls ' || c.oid::regclass || ' ' || c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public','drizzle');
select 'sequence ' || schemaname || '.' || sequencename || ' ' || coalesce(last_value::text, '-') from pg_sequences where schemaname in ('public','drizzle');
SQL
}

# copy_out <url> <name>: a dump, and the fingerprints of exactly the same moment (one exported
# snapshot), so it can be compared even while people work.
copy_out() {
  local url="$1" out="$TMP/$2" snap="" i
  mkfifo "$out.in"
  "$BIN/psql" "$url" -XAtq -v ON_ERROR_STOP=1 < "$out.in" > "$out.raw" &
  local keeper=$!
  exec 7> "$out.in"
  printf "begin isolation level repeatable read read only; set local statement_timeout = 0; select 'SNAP ' || pg_export_snapshot();\n" >&7
  for i in $(seq 1 100); do
    snap="$(sed -n 's/^SNAP //p' "$out.raw")"
    [ -z "$snap" ] || break
    kill -0 "$keeper" 2>/dev/null || { echo "could not connect to $2" >&2; exec 7>&-; return 1; }
    sleep 0.2
  done
  [ -n "$snap" ] || { echo "no snapshot from $2" >&2; exec 7>&-; return 1; }
  "$BIN/pg_dump" "$url" --snapshot="$snap" --schema=public --schema=drizzle --no-owner --no-privileges > "$out.sql" || { exec 7>&-; return 1; }
  tail -n 5 "$out.sql" | grep -q "PostgreSQL database dump complete" || { echo "dump is incomplete" >&2; exec 7>&-; return 1; }
  { echo "select 'PRINTS';"; fingerprint_sql; echo "select 'SCHEMA';"; schema_sql; echo "commit;"; } >&7
  exec 7>&-
  wait "$keeper" || { echo "fingerprints of $2 failed" >&2; return 1; }
  sed '1,/^PRINTS$/d; /^SCHEMA$/,$d' "$out.raw" | LC_ALL=C sort > "$out.prints"
  sed '1,/^SCHEMA$/d' "$out.raw" | LC_ALL=C sort > "$out.schema"
  test -s "$out.prints" && test -s "$out.schema" || { echo "no fingerprints of $2" >&2; return 1; }
}
prints_of() {
  fingerprint_sql | "$BIN/psql" "$1" -XAtq -v ON_ERROR_STOP=1 | LC_ALL=C sort > "$2.prints"
  schema_sql | "$BIN/psql" "$1" -XAtq -v ON_ERROR_STOP=1 | LC_ALL=C sort > "$2.schema"
}

# compare <a> <b>: passes only when every table, index, trigger… matches.
compare() {
  local bad=0
  if ! diff "$TMP/$1.prints" "$TMP/$2.prints" > "$TMP/diff"; then echo "ROWS DIFFER:" >&2; cut -c1-200 "$TMP/diff" >&2; bad=1; fi
  if ! diff "$TMP/$1.schema" "$TMP/$2.schema" > "$TMP/diff"; then echo "STRUCTURE DIFFERS:" >&2; head -40 "$TMP/diff" | cut -c1-240 >&2; bad=1; fi
  [ "$bad" = 0 ] || return 1
  echo "identical: $(wc -l < "$TMP/$1.prints") tables, $(awk -F'|' '{n += $2} END {print n}' "$TMP/$1.prints") rows, $(wc -l < "$TMP/$1.schema") lines of structure"
}

# new_db <name>: empty, sorting like Supabase's (ICU en-US), owned by the app's role.
new_db() {
  as_pg -c "create database $1 owner orbitparts template template0 encoding 'UTF8' locale_provider icu icu_locale 'en-US' lc_collate 'en_US.UTF-8' lc_ctype 'en_US.UTF-8'"
  as_pg -d "$1" -c "drop schema public"
}
load() { "$BIN/psql" "$1" -Xq -1 -v ON_ERROR_STOP=1 -f "$2" > /dev/null; }
ready() {
  local i
  for i in $(seq 1 45); do curl -fsS -o /dev/null -m 5 "http://127.0.0.1:$1/api/ready" 2>/dev/null && return 0; sleep 1; done
  return 1
}
T0="$(date +%s)"

case "$CMD" in
list)
  backups | awk -F';' '{printf "%s  %6.1f MB  %s\n", $1, $3 / 1048576, $2}'
  ;;

restore)
  WHICH="${2:?$USAGE}"
  REPLACE="${3:-}"
  case "$REPLACE" in ""|--replace) ;; *) echo "$USAGE" >&2; exit 1 ;; esac
  idle_jobs
  if [ "$WHICH" != latest ] && [ -f "$WHICH" ]; then
    cp "$WHICH" "$TMP/from.sql.gz"
  else
    if [ "$WHICH" = latest ]; then WHICH="$(backups | tail -n 1 | cut -d';' -f2)"; fi
    [ -n "$WHICH" ] || { echo "no backups in R2" >&2; exit 1; }
    r2 copyto "$(backups_dir)/$WHICH" "$TMP/from.sql.gz" && [ -s "$TMP/from.sql.gz" ] || { echo "could not fetch $WHICH (see: move-db.sh list)" >&2; exit 1; }
  fi
  gzip -dc "$TMP/from.sql.gz" > "$TMP/from.sql"
  tail -n 5 "$TMP/from.sql" | grep -q "PostgreSQL database dump complete" || { echo "$WHICH is not a complete dump" >&2; exit 1; }
  seconds "fetched $WHICH ($(du -h "$TMP/from.sql" | cut -f1))"

  HAS=0
  if exists orbitparts; then HAS="$(rows_in orbitparts)"; fi
  if [ "$HAS" != 0 ] && [ "$REPLACE" != --replace ]; then
    echo "NOT RESTORED: the live database holds $HAS rows. Everything done since the backup would be gone from the site." >&2
    echo "To go back to $WHICH anyway, add --replace (the database of now is kept beside it)." >&2
    exit 1
  fi

  NEW=orbitparts_restore
  as_pg -c "drop database if exists $NEW with (force)"
  new_db "$NEW"
  load "$(local_url "$NEW")" "$TMP/from.sql"
  as_pg -d "$NEW" -c "analyze"
  MEMBERS="$(as_pg -d "$NEW" -Atc "select count(*) from public.members")"
  # A dump of an empty database is complete too.
  [ "$MEMBERS" != 0 ] || { echo "$WHICH holds no members, so it isn't a backup of the site" >&2; exit 1; }
  seconds "loaded beside the live database: $(rows_in "$NEW") rows, $MEMBERS members"

  OLD=""
  DONE=""
  install -m 600 -o orbit -g orbit "$ENVFILE" "$ENVFILE.before-restore"
  undo() {
    set +e
    trap - EXIT
    if [ -z "$DONE" ]; then
      systemctl stop orbitparts
      # The backup goes back to its side name, the database of before to its own.
      exists "$NEW" || as_pg -c "alter database orbitparts rename to $NEW"
      if [ -n "$OLD" ] && exists "$OLD"; then as_pg -c "alter database $OLD rename to orbitparts"; fi
      install -m 600 -o orbit -g orbit "$ENVFILE.before-restore" "$ENVFILE"
      systemctl start orbitparts
      echo "NOT RESTORED: everything is as it was." >&2
    fi
    cleanup
  }
  trap undo EXIT
  systemctl stop orbitparts
  # What still holds a connection (a psql, a deploy's tunnel) would stop the renames.
  as_pg -Atc "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('orbitparts', '$NEW')" > /dev/null
  if exists orbitparts; then
    OLD="orbitparts_old_$(date -u +%Y%m%d%H%M%S)"
    as_pg -c "alter database orbitparts rename to $OLD"
  fi
  as_pg -c "alter database $NEW rename to orbitparts"
  set_env SUPABASE_DIRECT_URL "$SUPABASE"
  set_env DIRECT_URL "$(local_url orbitparts)"
  set_env DATABASE_URL "$(local_url orbitparts)"
  sed -i '/^SUPABASE_IS_LIVE=/d' "$ENVFILE"
  if [ ! -e "$ROOT/current" ]; then
    DONE=1
    echo "restored $WHICH. No release is on this server yet: run Actions → Deploy now."
  else
    systemctl start orbitparts
    if ready 3000; then
      DONE=1
      echo "restored $WHICH, and the site runs on it."
    elif curl -sS -m 5 http://127.0.0.1:3000/api/ready | grep -q '"database":true'; then
      # The backup is from before the live release's newest migrations; Deploy applies them.
      DONE=1
      echo "restored $WHICH. It lacks the live release's newest migrations: $(curl -sS -m 5 http://127.0.0.1:3000/api/ready | sed -n 's/.*"missingMigrations":\[\([^]]*\)\].*/\1/p'). Pages can fail until they are applied."
      echo "- If one of them is what went wrong, do NOT run Deploy yet: it would apply it to this copy again. First fix or remove that migration in git; pushing that deploys it."
      echo "- If not: run Actions → Deploy now."
    else
      journalctl -u orbitparts -n 30 --no-pager >&2
      exit 1
    fi
  fi
  if [ -n "$OLD" ]; then echo "The database it replaced is kept as $OLD. Once it's no longer needed: sudo -u postgres dropdb $OLD"; fi
  seconds "switched"
  ;;

drill)
  # A scratch database of its own, so a drill never meets a rehearsal. Every table's rows are counted
  # exactly, in both databases (no hashing: cheap on the small VM, which also serves the site); the
  # copy must hold members and at least 90% of the live rows (the backup is a few hours old, and the
  # day's clean-ups run later). Load and counts at low priority, at night (the timer: Sunday 02:30 UTC).
  DB=orbitparts_drill
  RESULT="$ROOT/shared/drill.json"
  WHICH="${2:-}"
  VERDICT=""
  verdict() {
    local ok="$1" detail
    detail="$(printf '%s' "$2" | tr -d '"\\' | tr '\n' ' ' | cut -c1-300)"
    printf '{"at":"%s","ok":%s,"backup":"%s","detail":"%s"}\n' "$(date -u +%FT%TZ)" "$ok" "$(printf '%s' "$WHICH" | tr -d '"\\')" "$detail" > "$RESULT.new"
    chown orbit:orbit "$RESULT.new"; chmod 600 "$RESULT.new"; mv -f "$RESULT.new" "$RESULT"
    VERDICT=1
  }
  drill_end() {
    local code=$?
    set +e
    [ -n "$VERDICT" ] || verdict false "${FAILED:-stopped (exit $code)}: journalctl -u orbitparts-drill"
    as_pg -c "drop database if exists $DB with (force)" > /dev/null 2>&1
    cleanup
  }
  trap drill_end EXIT
  fail() { FAILED="$1"; echo "$1" >&2; exit 1; }
  counts() {
    as_pg -At -d "$1" <<'SQL'
select format('select %L, count(*) from %I.%I;', n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'drizzle')
\gexec
SQL
  }
  renice -n 10 $$ > /dev/null || true
  if [ -z "$WHICH" ]; then WHICH="$(backups | { grep ';daily/' || true; } | tail -n 1 | cut -d';' -f2)"; fi
  [ -n "$WHICH" ] || fail "no nightly backup in R2"
  r2 copyto "$(backups_dir)/$WHICH" "$TMP/from.sql.gz" && [ -s "$TMP/from.sql.gz" ] || fail "could not fetch $WHICH"
  gzip -dc "$TMP/from.sql.gz" > "$TMP/from.sql" || fail "$WHICH is not a gzip file"
  tail -n 5 "$TMP/from.sql" | grep -q "PostgreSQL database dump complete" || fail "$WHICH is not a complete dump"
  as_pg -c "drop database if exists $DB with (force)"
  new_db "$DB"
  load "$(local_url "$DB")" "$TMP/from.sql" || fail "$WHICH did not load"
  MEMBERS="$(as_pg -d "$DB" -Atc "select count(*) from public.members")"
  [ "$MEMBERS" != 0 ] || fail "$WHICH loaded but holds no members"
  counts "$DB" > "$TMP/drill.counts" || fail "could not count the copy"
  counts orbitparts > "$TMP/live.counts" || fail "could not count the live database"
  TABLES="$(wc -l < "$TMP/drill.counts")"
  ROWS="$(awk -F'|' '{n += $2} END {print n + 0}' "$TMP/drill.counts")"
  LIVE="$(awk -F'|' '{n += $2} END {print n + 0}' "$TMP/live.counts")"
  SIZE="$(du -h "$TMP/from.sql.gz" | cut -f1)"
  as_pg -c "drop database $DB with (force)"
  seconds "drill: $WHICH ($SIZE) loaded, $TABLES tables, $ROWS rows (live $LIVE), $MEMBERS members"
  [ "$((ROWS * 10))" -ge "$((LIVE * 9))" ] || fail "$WHICH ($SIZE) holds $ROWS rows, the live database $LIVE"
  verdict true "$WHICH ($SIZE): $TABLES tables, $ROWS rows (live $LIVE), $MEMBERS members"
  echo "drill passed; scratch copy removed, the site was not touched"
  ;;

rehearse)
  DB=orbitparts_rehearsal
  as_pg -c "drop database if exists $DB with (force)"
  FILE="${2:-}"
  if [ -n "$FILE" ]; then gzip -dc "$FILE" > "$TMP/from.sql"; else copy_out "$SUPABASE" from; fi
  seconds "copied out ($(du -h "$TMP/from.sql" | cut -f1))"
  new_db "$DB"
  load "$(local_url "$DB")" "$TMP/from.sql"
  as_pg -d "$DB" -c "analyze"
  seconds "loaded"
  prints_of "$(local_url "$DB")" "$TMP/to"
  if [ -n "$FILE" ]; then echo "restored: $(wc -l < "$TMP/to.prints") tables, $(awk -F'|' '{n += $2} END {print n}' "$TMP/to.prints") rows"; else compare from to; fi
  seconds "compared"
  # The live release on the copy, with the service's own settings, next to the site.
  cat > "$TMP/run" <<'RUN'
set -a
while IFS= read -r line; do case "$line" in [A-Z]*=*) export "${line%%=*}"="${line#*=}" ;; esac; done < "$1/shared/.env"
DATABASE_URL="$(cat "$2")" DIRECT_URL="$DATABASE_URL" NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3100
cd "$1/current" && exec node server.js
RUN
  local_url "$DB" > "$TMP/url"
  chmod 755 "$TMP"; chown orbit "$TMP/url"; chmod 644 "$TMP/run"
  setpriv --reuid=orbit --regid=orbit --init-groups env HOME=/home/orbit bash "$TMP/run" "$ROOT" "$TMP/url" > "$TMP/app.log" 2>&1 &
  APP=$!
  if ready 3100; then
    echo "the live release runs on it: $(curl -sS -m 10 http://127.0.0.1:3100/api/ready)"
    curl -sS -m 60 -H "Authorization: Bearer $(env_of CRON_SECRET)" http://127.0.0.1:3100/api/cron/health > "$TMP/health.json" || true
    node -e 'const h=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));for(const [k,c] of Object.entries(h.checks))console.log("  "+(c.ok?"ok  ":"FAIL")+" "+k+": "+c.detail);const bad=Object.entries(h.report.integrity).filter(([,n])=>n);console.log("  broken references: "+(bad.length?JSON.stringify(Object.fromEntries(bad)):"none"));console.log("  indexes missing: "+h.report.indexes.filter(i=>!i.present).length)' "$TMP/health.json" || head -c 400 "$TMP/health.json"
  else
    echo "the live release did not start on the copy:" >&2; tail -20 "$TMP/app.log" >&2; exit 1
  fi
  kill "$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true; APP=""
  for where in Supabase "our server"; do
    u="$SUPABASE"; [ "$where" = Supabase ] || u="$(local_url "$DB")"
    printf '%s: a small query takes ' "$where"
    { echo '\timing on'; for _ in 1 2 3 4 5 6 7 8 9; do echo 'select 1;'; done; } | "$BIN/psql" "$u" -XAtq | awk '/^Time:/ {print $2}' | sort -n | sed -n 5p | sed 's/$/ ms/'
  done
  as_pg -c "drop database $DB with (force)"
  echo "rehearsal done, scratch copy removed; the site was not touched"
  ;;

switch)
  [ -z "$MOVED" ] || { echo "already on our own server" >&2; exit 1; }
  # Without the code that knows about it, the next deploy would migrate Supabase instead.
  grep -rqs SUPABASE_DIRECT_URL "$ROOT/current/.next/server" || { echo "deploy the release that knows about our own database first" >&2; exit 1; }
  idle_jobs
  if [ -n "$(as_pg -Atc "select 1 from pg_database where datname = 'orbitparts'")" ]; then
    as_pg -c "alter database orbitparts rename to orbitparts_old_$(date -u +%Y%m%d%H%M%S)"
  fi
  install -m 600 -o orbit -g orbit "$ENVFILE" "$ENVFILE.before-move"
  DONE=""
  undo() {
    set +e
    trap - EXIT
    if [ -z "$DONE" ]; then
      install -m 600 -o orbit -g orbit "$ENVFILE.before-move" "$ENVFILE"
      systemctl restart orbitparts
      echo "NOT SWITCHED: the site is back on Supabase, where nothing was changed." >&2
    fi
    cleanup
  }
  trap undo EXIT
  systemctl stop orbitparts
  copy_out "$SUPABASE" from
  seconds "site stopped, data copied out"
  new_db orbitparts
  load "$(local_url orbitparts)" "$TMP/from.sql"
  as_pg -d orbitparts -c "analyze"
  prints_of "$(local_url orbitparts)" "$TMP/to"
  compare from to
  seconds "loaded and compared"
  set_env SUPABASE_DIRECT_URL "$SUPABASE"
  set_env DIRECT_URL "$(local_url orbitparts)"
  set_env DATABASE_URL "$(local_url orbitparts)"
  sed -i '/^SUPABASE_IS_LIVE=/d' "$ENVFILE"
  systemctl start orbitparts
  ready 3000 || { journalctl -u orbitparts -n 30 --no-pager >&2; exit 1; }
  DONE=1
  seconds "site running on our own server"
  ;;

back)
  [ -n "$MOVED" ] || { echo "the site is on Supabase already" >&2; exit 1; }
  install -m 600 -o orbit -g orbit "$ENVFILE" "$ENVFILE.before-back"
  DONE=""
  undo() {
    set +e
    trap - EXIT
    if [ -z "$DONE" ]; then
      install -m 600 -o orbit -g orbit "$ENVFILE.before-back" "$ENVFILE"
      systemctl restart orbitparts
      echo "NOT MOVED BACK: the site stays on our own server." >&2
    fi
    cleanup
  }
  trap undo EXIT
  systemctl stop orbitparts
  copy_out "$(env_of DIRECT_URL)" from
  # One transaction: Supabase ends up with all of it or keeps what it had.
  { echo "set client_min_messages = warning; drop schema if exists public cascade; drop schema if exists drizzle cascade;"; cat "$TMP/from.sql"; } > "$TMP/replace.sql"
  load "$SUPABASE" "$TMP/replace.sql"
  prints_of "$SUPABASE" "$TMP/to"
  compare from to
  seconds "copied to Supabase and compared"
  set_env DIRECT_URL "$SUPABASE"
  set_env DATABASE_URL "$(printf '%s' "$SUPABASE" | sed 's#supabase.com:5432/#supabase.com:6543/#')"
  sed -i '/^SUPABASE_DIRECT_URL=/d' "$ENVFILE"
  # Tells the Deploy workflow it's meant: any other server on Supabase is one that was never moved
  # and would show, and change, the old copy.
  set_env SUPABASE_IS_LIVE 1
  systemctl start orbitparts
  ready 3000 || { journalctl -u orbitparts -n 30 --no-pager >&2; exit 1; }
  DONE=1
  echo "the site is on Supabase again; our server's copy stays until the next switch"
  ;;
*) echo "$USAGE" >&2; exit 1 ;;
esac
exit 0
}
