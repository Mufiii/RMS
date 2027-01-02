#!/usr/bin/env bash
# Database backup: a verified dump, 30 daily and 12 monthly copies, and an off-machine copy.
# Reads DATABASE_URL, BACKUP_DIR and BACKUP_REMOTE (an rclone destination).
# BACKUP_LOCAL_ONLY=true skips the off-machine copy (rehearsals only).
# BACKUP_PING_URL (optional) is a healthchecks.io-style monitor: it is called after a successful
# off-machine backup, and with /fail appended when the run fails. No data is sent.
set -euo pipefail

notify() {
  [ -n "${BACKUP_PING_URL:-}" ] || return 0
  curl -fsS --max-time 10 --retry 3 --output /dev/null "${BACKUP_PING_URL%/}$1" ||
    echo "Could not reach the backup monitor." >&2
}
trap 'rc=$?; [ "$rc" -eq 0 ] || notify /fail' EXIT

: "${DATABASE_URL:?not set}" "${BACKUP_DIR:?not set}"
url="${DATABASE_URL%%\?*}" # pg tools reject Prisma's ?schema= suffix
umask 077
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/monthly"

file="$BACKUP_DIR/daily/rms-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --dbname="$url" --file="$file.part"
pg_restore --list "$file.part" >/dev/null # fails on a truncated or unreadable dump
mv "$file.part" "$file"

monthly="$BACKUP_DIR/monthly/rms-$(date +%Y%m).dump"
[ -e "$monthly" ] || cp "$file" "$monthly"

# Names sort by date, so everything before the newest N goes.
prune() { ls -1 "$1"/rms-*.dump | head -n -"$2" | while read -r old; do rm -- "$old"; done; }
prune "$BACKUP_DIR/daily" 30
prune "$BACKUP_DIR/monthly" 12

if [ -n "${BACKUP_REMOTE:-}" ]; then
  # copy, not sync: losing the local folder must never empty the remote one.
  rclone copy "$BACKUP_DIR" "$BACKUP_REMOTE" --include '*.dump'
  offsite=true
elif [ "${BACKUP_LOCAL_ONLY:-}" != "true" ]; then
  echo "BACKUP_REMOTE is not set: $file exists only on this machine." >&2
  exit 1
fi

date -u +%Y-%m-%dT%H:%M:%SZ >"$BACKUP_DIR/last-success" # shown in Settings
echo "Backup ok: $file"
# A local-only rehearsal must not tell the monitor that an off-machine copy exists.
[ "${offsite:-}" != "true" ] || notify ""
