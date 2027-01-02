# Deployment

Hosting: **Linux VPS** (Ubuntu 24.04 LTS, 2 GB RAM), decided 2027-01-02. The shop PC option was not chosen.

Layout on the server:

| Path | What |
|---|---|
| `/opt/rms/releases/<tag>` | One folder per installed release |
| `/opt/rms/current` | Link to the running release |
| `/opt/rms/browsers` | Chromium for PDFs |
| `/etc/rms/rms.env` | Settings and secrets ([template](../deploy/rms.env.example)) |
| `/var/backups/rms` | Database dumps |

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `AUTH_SECRET` | Session signing secret, 32+ random characters |
| `COOKIE_SECURE` | `true`: secure session cookie and HSTS. Read at build time too |
| `TRUST_PROXY_HEADERS` | `true` behind Caddy: the login lock uses the visitor's address |
| `INTERNAL_BASE_URL` | Only if the app is not at `http://127.0.0.1:$PORT` (PDFs) |
| `PLAYWRIGHT_BROWSERS_PATH` | Where Chromium is installed, the same for install and service |
| `APP_TIMEZONE` | `Asia/Kolkata` |
| `BACKUP_DIR`, `BACKUP_REMOTE` | Dump folder and rclone destination |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` | First admin, used once |

## First install

As root:

```sh
# PostgreSQL 18 from the PGDG apt repository, Node.js 24 from NodeSource, Caddy from its apt repository.
apt install -y git rclone ufw
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable

useradd --system --create-home --home-dir /home/rms --shell /usr/sbin/nologin rms
sudo -u postgres psql -c "CREATE ROLE rms LOGIN CREATEDB PASSWORD 'CHANGE_ME'"
sudo -u postgres createdb --owner=rms rms

install -d -o rms -g rms /opt/rms /opt/rms/releases /opt/rms/browsers /var/backups/rms
install -d -g rms -m 750 /etc/rms
sudo -u rms git clone --depth 1 --branch <tag> <repository url> /opt/rms/releases/<tag>
install -g rms -m 640 /opt/rms/releases/<tag>/deploy/rms.env.example /etc/rms/rms.env
nano /etc/rms/rms.env          # fill in every value
sudo -u rms rclone config      # create the remote named in BACKUP_REMOTE
```

Then build and start:

```sh
cd /opt/rms/releases/<tag>
run() { sudo -u rms bash -c 'set -a; . /etc/rms/rms.env; set +a; exec "$@"' _ "$@"; }
run npm ci --include=dev
npx playwright install-deps chromium
run npx playwright install chromium
run npm run build
run npx prisma migrate deploy
run npm run db:seed
ln -sfn /opt/rms/releases/<tag> /opt/rms/current

cp deploy/rms.service deploy/rms-backup.service deploy/rms-backup.timer /etc/systemd/system/
cp deploy/Caddyfile /etc/caddy/Caddyfile     # edit the domain
systemctl daemon-reload
systemctl enable --now rms rms-backup.timer
systemctl reload caddy
```

Also turn on `unattended-upgrades`, allow SSH by key only, and install Fail2ban.

## Before the shop starts using it

1. Sign in as the first admin, then create a **second admin** so a forgotten password cannot lock the shop out.
2. Check that the Users page has no `staff` "Demo Staff" account.
3. Import the shop's data into this new database: dry run first, then
   `npx tsx scripts/import-excel.ts <file.xlsx> --confirm --database=rms`. Delete the spreadsheet from the server.
4. Run a backup (`systemctl start rms-backup`) and complete the restore drill below.
5. Download one receipt PDF and print a receipt and a statement on the shop's printer.

## Updating

Tag a release on `main`, then on the server:

```sh
sudo /opt/rms/current/deploy/update.sh <tag>
```

It builds the new release while the old one serves, stops the app, backs up, applies migrations,
switches over and checks `/api/health`. If that fails it goes back to the previous release. If
migrations had already run and the old release misbehaves, restore the backup it just made.

## Backups and restore

`rms-backup.timer` runs [backup.sh](../deploy/backup.sh) at 21:30 India time: 30 daily and 12 monthly
dumps, copied to `BACKUP_REMOTE`. A run without an off-machine copy fails. Settings shows the last
success and warns after 36 hours. Check a failure with `journalctl -u rms-backup`.

**Restore drill** (before go-live, then every few months), as the `rms` user with the env file loaded:

```sh
deploy/restore.sh /var/backups/rms/daily/<newest>.dump rms_drill
# compare the printed counts with the app, then:
dropdb --maintenance-db="${DATABASE_URL%/*}/postgres" rms_drill
```

After losing the server: do a first install, copy the dumps back with `rclone copy`, restore into a new
database and point `DATABASE_URL` at it.

## Monitoring

- `/api/health` checks the database connection. Point a free uptime monitor (e.g. UptimeRobot) at it.
- Logs: `journalctl -u rms`.
