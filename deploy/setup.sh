#!/usr/bin/env bash
# One-time setup of the OrbitParts server: an Oracle Cloud Always Free Ubuntu 24.04 VM (Mumbai).
# Vercel Hobby's 4 Active-CPU-hours a month ran out and paused the site until the month reset;
# our own server has no CPU cap (Harel, 2026-11-06). Works on the 1 GB AMD micro VM as well as
# the Ampere A1 one: GitHub Actions builds, the server only runs the standalone bundle.
#
# Run from a PC that can SSH in as the image's default user (ubuntu), from the repo root:
#   ssh ubuntu@<ip> "sudo SET_ENV_SCRIPT=$(base64 -w0 deploy/set-env.sh) BACKUP_SCRIPT=$(base64 -w0 deploy/backup.sh) bash -s <site-host> '<deploy public key>'" < deploy/setup.sh
# It is safe to run again (to change the host name or the deploy key, or to add what's new here).
#
# What it sets up:
#   - Node 22 and Caddy (HTTPS from Let's Encrypt, reverse proxy to Next on 127.0.0.1:3000)
#   - user "orbit" that GitHub Actions deploys as (.github/workflows/deploy.yml, deploy/release.sh)
#   - /opt/orbitparts/{releases,incoming,shared}; current -> the live release
#   - 2 GB swap (the micro VM has 1 GB of memory)
#   - orbitparts.service (Next's standalone server.js) reading secrets from /opt/orbitparts/shared/.env
#   - orbitparts-keep-alive.timer: the daily /api/cron/keep-alive Vercel Cron used to call
#   - orbitparts-backup-hourly.timer: installed but left off (docs/runbook.md, "Hourly backups")
#   - orbitparts-backup.timer: the nightly pg_dump of the database to R2 (deploy/backup.sh), with
#     pg_dump 17 from apt.postgresql.org (Ubuntu 24.04 has 16, which can't dump Postgres 17) and rclone
#   - ports 80 and 443 open in the VM's own firewall (Oracle's Ubuntu image rejects them)
set -euo pipefail
# In braces: bash reads all of it from stdin before a command in it (apt) can.
{
SITE_HOST="${1:?usage: setup.sh <site-host> '<deploy public key>'}"
DEPLOY_KEY="${2:?usage: setup.sh <site-host> '<deploy public key>'}"
ROOT=/opt/orbitparts
# NEEDRESTART_MODE=l: run again on a live server, installing never restarts the site by itself.
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l

apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

# pg_dump 17 for the nightly backup (Supabase runs Postgres 17 and pg_dump must be at least that),
# from the PostgreSQL project's own apt repository, and rclone to upload to R2.
if [ ! -x /usr/lib/postgresql/17/bin/pg_dump ]; then
  apt-get install -y postgresql-common
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  apt-get install -y postgresql-client-17
fi
command -v rclone >/dev/null || apt-get install -y rclone

# Node 22, the version CI builds with.
if ! node --version 2>/dev/null | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Caddy from its own apt repository.
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

# Swap, so a busy moment on the 1 GB VM slows down instead of killing Node.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Deploy user: GitHub Actions logs in with this key and may only restart the app as root.
id orbit >/dev/null 2>&1 || useradd --create-home --shell /bin/bash orbit
install -d -m 700 -o orbit -g orbit /home/orbit/.ssh
printf '%s\n' "$DEPLOY_KEY" > /home/orbit/.ssh/authorized_keys
chown orbit:orbit /home/orbit/.ssh/authorized_keys
chmod 600 /home/orbit/.ssh/authorized_keys
cat > /etc/sudoers.d/orbitparts <<'EOF'
orbit ALL=(root) NOPASSWD: /usr/bin/systemctl restart orbitparts, /usr/bin/journalctl -u orbitparts -n 40 --no-pager
EOF
chmod 440 /etc/sudoers.d/orbitparts
visudo -cf /etc/sudoers.d/orbitparts

install -d -o orbit -g orbit "$ROOT" "$ROOT/releases" "$ROOT/incoming"
install -d -o root -g root "$ROOT/bin"
# deploy/set-env.sh, sent along by whoever runs this setup (see the usage line at the top).
if [ -n "${SET_ENV_SCRIPT:-}" ]; then printf '%s' "$SET_ENV_SCRIPT" | base64 -d > "$ROOT/bin/set-env"; chmod 755 "$ROOT/bin/set-env"; fi
# deploy/backup.sh, the same way.
if [ -n "${BACKUP_SCRIPT:-}" ]; then printf '%s' "$BACKUP_SCRIPT" | base64 -d > "$ROOT/bin/backup"; chmod 755 "$ROOT/bin/backup"; fi
install -d -m 700 -o orbit -g orbit "$ROOT/shared"
if [ ! -f "$ROOT/shared/.env" ]; then
  install -m 600 -o orbit -g orbit /dev/null "$ROOT/shared/.env"
fi

# The app. EnvironmentFile is read literally (no $ expansion), so passwords with $ stay intact.
cat > /etc/systemd/system/orbitparts.service <<EOF
[Unit]
Description=OrbitParts (Next.js)
After=network-online.target
Wants=network-online.target
ConditionPathExists=$ROOT/current

[Service]
User=orbit
WorkingDirectory=$ROOT/current
EnvironmentFile=$ROOT/shared/.env
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT=3000
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
# Next finishes open requests before it stops, and takes no new ones meanwhile. One slow request
# (a new Onshape version takes over a minute) must not keep everyone out for systemd's 90 s; with
# this, a restart fits in the 30 s Caddy holds requests (OPS2-8).
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
EOF

# Daily housekeeping, at the time the Vercel Cron ran (06:00 UTC).
cat > /etc/systemd/system/orbitparts-keep-alive.service <<EOF
[Unit]
Description=OrbitParts daily keep-alive, backup and clean-up
After=orbitparts.service
StartLimitIntervalSec=2h
StartLimitBurst=3

[Service]
Type=oneshot
User=orbit
EnvironmentFile=$ROOT/shared/.env
# A run missed while the server was off starts at boot, before the site is up: wait for it. The
# work itself is asked for once per try, and tried again twice, since a failed step answers 500.
ExecStartPre=/usr/bin/curl -fsS -o /dev/null -m 5 --retry 60 --retry-delay 3 --retry-connrefused http://127.0.0.1:3000/api/ready
Restart=on-failure
RestartSec=10min
ExecStart=/usr/bin/curl -fsS -m 300 -H "Authorization: Bearer \${CRON_SECRET}" http://127.0.0.1:3000/api/cron/keep-alive
EOF
cat > /etc/systemd/system/orbitparts-keep-alive.timer <<'EOF'
[Unit]
Description=Run OrbitParts keep-alive daily

[Timer]
OnCalendar=*-*-* 06:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

# Database backups to R2 (deploy/backup.sh): nightly, well before the shop's day in Israel, and
# hourly for the season. A failed one is tried again: at boot Postgres or the network may not be
# there yet, and R2 has bad minutes.
backup_service() {
  cat > "/etc/systemd/system/$1.service" <<EOF
[Unit]
Description=OrbitParts $2 database backup to R2
After=network-online.target postgresql@17-main.service
Wants=network-online.target
ConditionPathExists=$ROOT/bin/backup
StartLimitIntervalSec=30min
StartLimitBurst=5

[Service]
Type=oneshot
User=orbit
EnvironmentFile=$ROOT/shared/.env
ExecStart=$ROOT/bin/backup $3
Restart=on-failure
RestartSec=60
PrivateTmp=yes
Nice=10
TimeoutStartSec=30min
EOF
}
backup_service orbitparts-backup nightly daily
backup_service orbitparts-backup-hourly hourly hourly
cat > /etc/systemd/system/orbitparts-backup-hourly.timer <<'EOF'
[Unit]
Description=Run the OrbitParts database backup hourly

[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
EOF
cat > /etc/systemd/system/orbitparts-backup.timer <<'EOF'
[Unit]
Description=Run the OrbitParts database backup nightly

[Timer]
OnCalendar=*-*-* 01:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
# Not the hourly backup: it is turned on for the season (docs/runbook.md, "Hourly backups").
systemctl enable orbitparts.service orbitparts-keep-alive.timer orbitparts-backup.timer
systemctl start orbitparts-keep-alive.timer orbitparts-backup.timer

# HTTPS in front of Next. Caddy passes X-Forwarded-Proto/Host on, so Next sees the https origin.
# lb_try_*: while Node restarts (each deploy: about 2 s, up to 20 more for a slow request) Caddy holds a request and retries it
# instead of answering 502, which the offline service worker would show (2026-12-16).
cat > /etc/caddy/Caddyfile <<EOF
$SITE_HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000 {
		lb_try_duration 30s
		lb_try_interval 250ms
	}
}
EOF
systemctl reload caddy || systemctl restart caddy

# Oracle's Ubuntu image ends INPUT with a REJECT rule; let web traffic in ahead of it.
for port in 80 443; do
  if ! iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    line=$(iptables -L INPUT --line-numbers | awk '/REJECT/ {print $1; exit}')
    if [ -n "$line" ]; then
      iptables -I INPUT "$line" -p tcp -m state --state NEW --dport "$port" -j ACCEPT
    else
      iptables -A INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT
    fi
  fi
done
netfilter-persistent save

echo
echo "Server ready for $SITE_HOST."
echo "Next: docs/runbook.md, A new server."
exit 0
}
