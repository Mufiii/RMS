#!/usr/bin/env bash
# Runs a command as the app user with the app's settings, in the current folder.
#   cd /opt/rms/current && sudo deploy/run.sh npm run db:seed
set -euo pipefail
exec sudo -H -u rms bash -c 'set -a; . /etc/rms/rms.env; set +a; exec "$@"' _ "$@"
