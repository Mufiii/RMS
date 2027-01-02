#!/usr/bin/env bash
# Installs a tagged release on the VPS, with a backup first and rollback if it will not start.
#   sudo /opt/rms/current/deploy/update.sh v0.9.0
# A dropped SSH session does not stop it; everything is also written to the log file.
set -Eeuo pipefail # -E: the rollback trap must also fire inside functions
tag="${1:?usage: update.sh <git tag>}"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
app="${RMS_APP:-/opt/rms}"
env_file="${RMS_ENV:-/etc/rms/rms.env}"
log="${RMS_LOG:-/var/log/rms-update.log}"
release="$app/releases/$tag"

# The work runs in its own session, which a closed terminal cannot reach: ignoring SIGHUP
# is not enough, because Node resets it. This first process only follows the log.
if [ -z "${RMS_DETACHED:-}" ]; then
  touch "$log"
  from=$(($(wc -l <"$log") + 1))
  RMS_DETACHED=1 setsid bash "$0" "$@" </dev/null >>"$log" 2>&1 &
  child=$!
  trap '' HUP PIPE
  trap 'kill -TERM -- "-$child" 2>/dev/null || true' INT TERM # Ctrl-C still cancels
  tail -n "+$from" -f --pid="$child" "$log" || true
  rc=0
  wait "$child" || rc=$?
  while kill -0 "$child" 2>/dev/null; do rc=0; wait "$child" || rc=$?; done
  exit "$rc"
fi
echo "=== $(date -Is) update to $tag"

# Runs a command as the app user, inside a folder, with the app's environment.
as_rms() {
  sudo -H -u rms bash -c 'set -a; . "$1"; set +a; cd "$2"; shift 2; exec "$@"' _ "$env_file" "$@"
}

if grep -Eq '^SEED_DEV_DATA="?true' "$env_file"; then
  echo "SEED_DEV_DATA=true in $env_file: this adds a public demo login. Remove it." >&2
  exit 1
fi
[ ! -e "$release" ] || { echo "$release already exists. If an earlier update failed, remove it and retry." >&2; exit 1; }

previous="$(readlink -f "$app/current")"
repo="${REPO:-$(as_rms "$previous" git remote get-url origin)}"

# Build while the old version keeps serving.
as_rms "$app/releases" git clone --depth 1 --branch "$tag" "$repo" "$release"
as_rms "$release" npm ci --include=dev
as_rms "$release" npx playwright install chromium
as_rms "$release" npm run build

# From the stop until the health check passes, any failure or interruption goes back.
rollback() {
  trap - ERR INT TERM
  set +e
  ln -sfn "$previous" "$app/current"
  systemctl restart rms
  echo "Update failed or was interrupted: went back to $previous." >&2
  echo "If migrations had run, see 'When an update fails' in docs/04-deployment.md." >&2
  exit 1
}
trap rollback ERR INT TERM

systemctl stop rms
as_rms "$release" bash deploy/backup.sh
as_rms "$release" npx prisma migrate deploy
ln -sfn "$release" "$app/current"
systemctl start rms
curl -fsS --retry 20 --retry-delay 2 --retry-connrefused http://127.0.0.1:3000/api/health
trap - ERR INT TERM

echo
echo "Updated to $tag. Now sign in, open one order and download a receipt PDF."
