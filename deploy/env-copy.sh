#!/usr/bin/env bash
# A copy of the server's settings and secrets (/opt/orbitparts/shared/.env) kept off the server. Without
# one, losing the server means a new key from every service, and everyone connecting Onshape and
# turning notifications on again (OPS2-3). Harel runs it himself, from Git Bash in the repo root:
#   bash deploy/env-copy.sh save <server-ip> [folder]     after setup, and whenever a secret changes
#   bash deploy/env-copy.sh put <new-server-ip> <file>    on a new server, after deploy/setup.sh
#
# save asks for a passphrase and writes orbitparts-env-YYYY-MM-DD.enc (in the home folder unless a
# folder is given). The settings go from the server straight into the encryption: never on the
# screen, in a log or on this PC's disk. Only the names are shown. The file is safe to keep in the
# team's Drive; the passphrase goes in a password manager, not next to it, and in no chat.
set -euo pipefail
USAGE="usage: bash deploy/env-copy.sh save <server-ip> [folder] | put <new-server-ip> <file>"
CMD="${1:?$USAGE}"
HOST="${2:?$USAGE}"
ADMIN_KEY=~/.ssh/orbitparts_admin
ENVFILE=/opt/orbitparts/shared/.env
on_server() { ssh -i "$ADMIN_KEY" "ubuntu@$HOST" "$@"; }

# What was typed, without what a paste adds: Git Bash wraps it in ESC[200~ ... ESC[201~ (as in
# deploy/enter-secrets.sh), and the markers would become part of the passphrase without showing.
clean() {
  local value="$1"
  value="${value//$'\e'\[200~/}"
  value="${value//$'\e'\[201~/}"
  printf '%s' "$value" | tr -d '\000-\037\177' | sed -E 's/^[[:space:]]+|[[:space:]]+$//g'
}
# Read hidden from the keyboard and handed to openssl through its environment, on no command line.
ask() {
  local value
  printf '\e[?2004l' > /dev/tty
  read -rsp "$1: " value < /dev/tty
  value="$(clean "$value")"
  # The count shows, so a paste that arrived short is seen before it locks anything.
  printf '(%s characters)\n\e[?2004h' "${#value}" > /dev/tty
  printf '%s' "$value"
}
encrypt() { ENV_COPY_PASS="$PASS" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:ENV_COPY_PASS "$@"; }

case "$CMD" in
save)
  FILE="${3:-$HOME}/orbitparts-env-$(date +%F).enc"
  PASS="$(ask "A new passphrase, 12 characters or more")"
  [ "${#PASS}" -ge 12 ] || { echo "only ${#PASS} characters, nothing saved" >&2; exit 1; }
  [ "$PASS" = "$(ask "The same again")" ] || { echo "not the same, nothing saved" >&2; exit 1; }
  on_server "sudo cat $ENVFILE" | encrypt > "$FILE.part"
  # Opened again and compared with the server's, so a bad copy isn't found out on the day it's needed.
  THERE="$(on_server "sudo sha256sum $ENVFILE" | cut -d' ' -f1)"
  HERE="$(encrypt -d < "$FILE.part" | sha256sum | cut -d' ' -f1)"
  [ -n "$THERE" ] && [ "$THERE" = "$HERE" ] || { echo "the copy doesn't match the server's, try again" >&2; exit 1; }
  mv "$FILE.part" "$FILE"
  echo "Saved and checked: $FILE"
  encrypt -d < "$FILE" | cut -d= -f1 | sed 's/^/  /'
  echo "Now: the file into the team's Drive, the passphrase into a password manager."
  ;;
put)
  FILE="${3:?$USAGE}"
  test -f "$FILE" || { echo "no such file: $FILE" >&2; exit 1; }
  # deploy/setup.sh leaves an empty one. Anything else is a server in use.
  if on_server "sudo test -s $ENVFILE"; then echo "$HOST already has settings, nothing changed" >&2; exit 1; fi
  PASS="$(ask "The copy's passphrase")"
  encrypt -d < "$FILE" 2> /dev/null | grep '^R2_BUCKET=' > /dev/null || { echo "wrong passphrase, or not a copy made by this script; nothing changed" >&2; exit 1; }
  encrypt -d < "$FILE" | on_server "sudo -u orbit sh -c 'umask 077; cat > $ENVFILE.new && mv $ENVFILE.new $ENVFILE'"
  echo "The settings are on $HOST:"
  on_server "sudo cut -d= -f1 $ENVFILE" | sed 's/^/  /'
  echo "Next: docs/runbook.md, A new server."
  ;;
*) echo "$USAGE" >&2; exit 1 ;;
esac
