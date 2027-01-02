#!/usr/bin/env bash
# Installs a tagged release on the VPS, with a backup first and rollback if it will not start.
#   sudo /opt/rms/current/deploy/update.sh v0.9.0
set -Eeuo pipefail # -E: the rollback trap must also fire inside as_rms
tag="${1:?usage: update.sh <git tag>}"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
app=/opt/rms
env_file=/etc/rms/rms.env
release="$app/releases/$tag"

# Runs a command as the app user, inside a folder, with the app's environment.
as_rms() {
  sudo -u rms bash -c 'set -a; . "$1"; set +a; cd "$2"; shift 2; exec "$@"' _ "$env_file" "$@"
}

if grep -Eq '^SEED_DEV_DATA="?true' "$env_file"; then
  echo "SEED_DEV_DATA=true in $env_file: this adds a public demo login. Remove it." >&2
  exit 1
fi
[ ! -e "$release" ] || { echo "$release already exists." >&2; exit 1; }

previous="$(readlink -f "$app/current" || true)"
repo="${REPO:-$(as_rms "$previous" git remote get-url origin)}"

# Build while the old version keeps serving.
as_rms "$app/releases" git clone --depth 1 --branch "$tag" "$repo" "$release"
as_rms "$release" npm ci --include=dev
as_rms "$release" npx playwright install chromium
as_rms "$release" npm run build

rollback() {
  echo "Update failed: going back to $previous." >&2
  ln -sfn "$previous" "$app/current"
  systemctl restart rms
  echo "If migrations ran and the old version misbehaves, restore the backup above (deploy/restore.sh)." >&2
}
trap rollback ERR

systemctl stop rms
as_rms "$release" bash deploy/backup.sh
as_rms "$release" npx prisma migrate deploy
ln -sfn "$release" "$app/current"
systemctl start rms
curl -fsS --retry 20 --retry-delay 2 --retry-connrefused http://127.0.0.1:3000/api/health
trap - ERR

echo
echo "Updated to $tag. Now sign in, open one order and download a receipt PDF."
