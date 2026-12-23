#!/usr/bin/env bash
# Postgres 17 on our own server, so the app's reads no longer count toward Supabase's 5 GB of
# traffic a month (Harel, 2026-12-23). Installs an empty database server only: the site keeps using
# whatever DATABASE_URL says until deploy/move-db.sh moves it. Safe to run again. From a PC, repo root:
#   ssh ubuntu@<ip> "sudo bash -s" < deploy/database.sh
#
#   - PostgreSQL 17 (Supabase's version) from apt.postgresql.org, which setup.sh added for pg_dump
#   - listens on 127.0.0.1 only; the firewall lets in nothing but 22, 80 and 443 anyway
#   - the same sorting as Supabase (ICU en-US), so lists keep their order
#   - role "orbitparts" (no superuser) that owns the data; its address goes to .env as
#     LOCAL_DATABASE_URL, never printed
set -euo pipefail
# In braces: bash reads all of it from stdin before a command in it can.
{
ROOT=/opt/orbitparts
# NEEDRESTART_MODE=l: installing never restarts the running site by itself.
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
test -x "$ROOT/bin/set-env" || { echo "run deploy/setup.sh first" >&2; exit 1; }

if [ ! -x /usr/lib/postgresql/17/bin/postgres ]; then
  # No automatic cluster: it is made below with checksums (a damaged disk page is noticed).
  install -d /etc/postgresql-common
  [ -f /etc/postgresql-common/createcluster.conf ] || touch /etc/postgresql-common/createcluster.conf
  sed -i '/^#\?create_main_cluster/d' /etc/postgresql-common/createcluster.conf
  echo "create_main_cluster = false" >> /etc/postgresql-common/createcluster.conf
  apt-get update -qq
  apt-get install -y -qq postgresql-17
fi
locale -a | grep -qix 'en_US.utf8' || locale-gen en_US.UTF-8
if ! pg_lsclusters -h | grep -qE '^17 +main '; then
  pg_createcluster 17 main --locale=en_US.UTF-8 --encoding=UTF8 -- --data-checksums --auth-local=peer --auth-host=scram-sha-256
fi

# Sized for the 6 GB VM it shares with Node; the data is about 40 MB. statement_timeout and jit as
# on Supabase, so a query behaves the same.
cat > /etc/postgresql/17/main/conf.d/orbitparts.conf <<'CONF'
listen_addresses = '127.0.0.1'
port = 5432
max_connections = 60
shared_buffers = 512MB
effective_cache_size = 2GB
work_mem = 16MB
maintenance_work_mem = 128MB
random_page_cost = 1.1
jit = off
statement_timeout = 120s
timezone = 'UTC'
log_min_duration_statement = 1s
CONF
systemctl enable -q postgresql
systemctl restart postgresql@17-main
for _ in $(seq 1 30); do pg_isready -q -h 127.0.0.1 && break; sleep 1; done
pg_isready -h 127.0.0.1

if ! sudo -u orbit grep -q '^LOCAL_DATABASE_URL=' "$ROOT/shared/.env"; then
  PW="$(openssl rand -hex 24)"
  # Through stdin, so the password is on no command line.
  sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 <<SQL
do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'orbitparts') then create role orbitparts login; end if; end \$\$;
set log_statement = 'none'; set log_min_duration_statement = -1;
alter role orbitparts password '$PW';
SQL
  printf '%s' "postgresql://orbitparts:$PW@127.0.0.1:5432/orbitparts" | sudo -u orbit "$ROOT/bin/set-env" LOCAL_DATABASE_URL
  unset PW
fi

# The site starts after its database when the server boots.
install -d /etc/systemd/system/orbitparts.service.d
cat > /etc/systemd/system/orbitparts.service.d/database.conf <<'UNIT'
[Unit]
After=postgresql@17-main.service
Wants=postgresql@17-main.service
UNIT
systemctl daemon-reload
echo "Postgres $(sudo -u postgres psql -XAtc 'show server_version') ready on 127.0.0.1:5432. The site still uses its old database: deploy/move-db.sh moves it."
exit 0
}
