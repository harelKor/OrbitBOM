#!/usr/bin/env bash
# Run once by Harel from Git Bash on his PC, from the repo root, after deploy/setup.sh:
#   bash deploy/enter-secrets.sh <server-ip>              (everything)
#   bash deploy/enter-secrets.sh <server-ip> KEY1 KEY2    (only those server keys, again)
# 1. Gives GitHub what the Deploy and Server env workflows need (deploy key, host, and at the end
#    the public Supabase values).
# 2. Asks for each outside service's secret and sends it straight to the
#    server's /opt/orbitparts/shared/.env. Nothing is printed, logged or kept on this PC.
#    Press Enter on one to skip it.
# 3. Makes the app's own random secrets the server doesn't have yet.
# Rebuilding a lost server: deploy/env-copy.sh put is faster and keeps everyone's Onshape sign-in.
set -euo pipefail
HOST="${1:?usage: bash deploy/enter-secrets.sh <server-ip> [KEY ...]}"
shift
ONLY=" $* "  # with keys named, only those are asked for and GitHub is left alone
ADMIN_KEY=~/.ssh/orbitparts_admin
DEPLOY_KEY=~/.ssh/orbitparts_deploy
GH="${GH:-$(command -v gh || echo "/c/Program Files/GitHub CLI/gh")}"

if [ "$ONLY" = "  " ]; then
echo "== GitHub secrets"
"$GH" secret set DEPLOY_HOST --body "$HOST"
"$GH" secret set DEPLOY_SSH_KEY < "$DEPLOY_KEY"
ssh-keyscan -t ed25519,ecdsa,rsa "$HOST" 2>/dev/null | "$GH" secret set DEPLOY_KNOWN_HOSTS
fi

echo
echo "== Server secrets (paste with Shift+Insert or right-click, then Enter; Enter alone skips)"
# Git Bash wraps a paste in ESC[200~ ... ESC[201~ ("bracketed paste"); a hidden read kept only
# the marker (2026-11-07). Turn it off while asking, strip any marker that still comes through,
# and show how many characters arrived so a bad paste is obvious. The key shows on this screen.
printf '\e[?2004l'
trap 'printf "\e[?2004h"' EXIT
ask() {
  local key="$1" where="$2" value
  if [ "$ONLY" != "  " ] && [[ "$ONLY" != *" $key "* ]]; then return; fi
  echo
  echo "$key  ($where)"
  read -rp "  paste, then Enter: " value
  printf '\e[1A\e[2K  (hidden)\n'  # take the pasted key back off the screen
  value="${value//$'\e'\[200~/}"
  value="${value//$'\e'\[201~/}"
  value="$(printf '%s' "$value" | tr -d '\r\033' | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')"
  if [ -z "$value" ]; then echo "  skipped"; return; fi
  if [ "${#value}" -lt 8 ]; then echo "  only ${#value} characters arrived, not saved; run again for this one"; return; fi
  echo "  received ${#value} characters"
  printf '%s' "$value" | ssh -i "$ADMIN_KEY" "ubuntu@$HOST" "sudo -u orbit /opt/orbitparts/bin/set-env $key"
}
ask NEXT_PUBLIC_SUPABASE_URL "Supabase → Project Settings → API: Project URL (public)"
ask NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY "same page: publishable key (public)"
ask R2_BUCKET              "the bucket's name in Cloudflare → R2: orbitbom"
ask R2_ACCOUNT_ID          "Cloudflare → R2 → Overview, right side: Account ID"
ask R2_ACCESS_KEY_ID       "Cloudflare → R2 → Manage API tokens → Create: Object Read & Write, bucket orbitbom"
ask R2_SECRET_ACCESS_KEY   "same new R2 token: Secret Access Key"
ask ONSHAPE_CLIENT_ID      "dev-portal.onshape.com → OAuth applications → the OrbitParts app"
ask ONSHAPE_CLIENT_SECRET  "same app; if it can't be shown again, reset/regenerate it there"
ask SERPER_API_KEY         "serper.dev → Dashboard → API key"
ask GEMINI_API_KEY         "aistudio.google.com → Get API key; a project with NO billing account, so it stays free"
ask ADMIN_EMAILS          "optional: emails made admin on first sign-in, comma-separated"

if [ "$ONLY" = "  " ]; then
  # The app's own secrets are only random: made on the server, and never replaced here (a new
  # ONSHAPE_TOKEN_KEY makes everyone connect Onshape again).
  # shellcheck disable=SC2016  # $k is the server's
  ssh -i "$ADMIN_KEY" "ubuntu@$HOST" 'for k in CRON_SECRET MCP_SECRET ONSHAPE_TOKEN_KEY PUSH_VAPID_SECRET; do sudo grep -q "^$k=" /opt/orbitparts/shared/.env || sudo -u orbit /opt/orbitparts/bin/set-env "$k" --generate; done'
  # The build bakes these two in. A new server that wasn't given them must not empty GitHub's.
  for key in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; do
    value="$(ssh -i "$ADMIN_KEY" "ubuntu@$HOST" "sudo sed -n 's/^$key=//p' /opt/orbitparts/shared/.env")"
    if [ -n "$value" ]; then "$GH" secret set "$key" --body "$value"; else echo "$key isn't on the server: GitHub's was left as it is"; fi
  done
fi

ssh -i "$ADMIN_KEY" "ubuntu@$HOST" "sudo systemctl restart orbitparts" || true
echo
echo "Done. Variables now on the server:"
ssh -i "$ADMIN_KEY" "ubuntu@$HOST" "sudo cut -d= -f1 /opt/orbitparts/shared/.env"
