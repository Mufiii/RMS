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
| `BACKUP_PING_URL` | Backup failure alert, see "Backups and restore". Empty means no alert |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` | First admin, used once |
| `NODE_ENV` | `production` |
| `SEED_DEV_DATA` | `false`: `true` adds a public demo login and is refused on a live server |

## Before you start (AWS)

- EC2 `t3.small` or larger in `ap-south-1`, Ubuntu 24.04 x86_64, encrypted disk, IMDSv2 required.
- An Elastic IP, and a DNS A record for the shop's domain pointing at it. Caddy cannot get a certificate
  until the record resolves.
- Security group: 80 and 443 from anywhere, 22 from your own address only. Use EC2, not Lightsail: backups sign in with an
  instance role, which Lightsail cannot have.
- A private S3 bucket with Block Public Access and versioning, and an instance role limited to
  `s3:ListBucket`, `s3:GetObject` and `s3:PutObject` on it.

## First install

Run these as the `ubuntu` user. `<tag>` is the release, `<repository url>` the Git address.

**1. Swap**, so a build cannot run out of memory while the app is serving:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**2. Packages.** Ubuntu's own Node.js is too old, so each comes from its publisher's repository:

```sh
sudo apt update && sudo apt install -y git curl rclone ufw fail2ban postgresql-common
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https

sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
sudo apt update && sudo apt install -y postgresql-18

curl -fsSL https://deb.nodesource.com/setup_24.x -o nodesource_setup.sh
sudo -E bash nodesource_setup.sh && sudo apt install -y nodejs
node -v    # must print v24

curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

sudo ufw allow 22 && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

**3. User, database and folders.** Make the database password with `openssl rand -hex 24`: letters and
digits only, because it goes into a URL and is read by both the shell and systemd.

```sh
sudo useradd --system --create-home --home-dir /home/rms --shell /usr/sbin/nologin rms
sudo -u postgres psql -c "CREATE ROLE rms LOGIN CREATEDB PASSWORD '<database password>'"
sudo -u postgres createdb --owner=rms rms

sudo install -d -o rms -g rms /opt/rms /opt/rms/releases /opt/rms/browsers /var/backups/rms
sudo install -d -g rms -m 750 /etc/rms
cd /opt/rms
sudo -H -u rms git clone --depth 1 --branch <tag> <repository url> /opt/rms/releases/<tag>
cd /opt/rms/releases/<tag>
sudo install -g rms -m 640 deploy/rms.env.example /etc/rms/rms.env
sudo nano /etc/rms/rms.env     # every value; BACKUP_REMOTE="s3backup:<bucket>/rms"
sudo deploy/run.sh rclone config create s3backup s3 provider AWS env_auth true region ap-south-1 no_check_bucket true
```

`deploy/run.sh` runs a command as `rms` with the settings loaded, in the current folder. Use it for
every command that needs the app's configuration.

**4. Build and start**, still in the release folder:

```sh
sudo deploy/run.sh npm ci --include=dev
sudo npx playwright install-deps chromium
sudo deploy/run.sh npx playwright install chromium
sudo deploy/run.sh npm run build
sudo deploy/run.sh npx prisma migrate deploy
sudo deploy/run.sh npm run db:seed
sudo sed -i '/^SEED_ADMIN_PASSWORD=/d' /etc/rms/rms.env     # only needed once
sudo ln -sfn /opt/rms/releases/<tag> /opt/rms/current

sudo cp deploy/rms.service deploy/rms-backup.service deploy/rms-backup.timer /etc/systemd/system/
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile     # the domain
sudo systemctl daemon-reload
sudo systemctl enable --now rms rms-backup.timer
sudo systemctl reload caddy
```

Check that `https://<domain>` loads and that `ss -ltn` shows ports 3000 and 5432 on 127.0.0.1 only.
Allow SSH by key only and turn on `unattended-upgrades`.

## Before the shop starts using it

1. Sign in as the first admin, then create a **second admin** so a forgotten password cannot lock the shop out.
2. Check that the Users page has no `staff` "Demo Staff" account.
3. Import the shop's data into this new database, before anyone types in a customer or product (the
   import refuses otherwise). Copy the spreadsheet to the server, then:

   ```sh
   sudo install -o rms -m 600 ~/stock.xlsx /opt/rms/import.xlsx
   cd /opt/rms/current
   sudo deploy/run.sh npx tsx scripts/import-excel.ts /opt/rms/import.xlsx --dry-run
   sudo deploy/run.sh npx tsx scripts/import-excel.ts /opt/rms/import.xlsx --confirm --database=rms
   sudo rm /opt/rms/import.xlsx ~/stock.xlsx
   ```

4. Set up the backup alert (see "Backups and restore"), run a backup
   (`sudo systemctl start rms-backup`) and complete the restore drill below.
5. Download one receipt PDF and print a receipt and a statement on the shop's printer.

## Updating

Tag a release on `main`, then on the server:

```sh
sudo /opt/rms/current/deploy/update.sh <tag>
```

It builds the new release while the old one serves, stops the app, backs up, applies migrations,
switches over and checks `/api/health`. A failure or Ctrl-C after the stop goes back to the previous
release; a dropped SSH session does not stop the run (reconnect and follow it with
`tail -f /var/log/rms-update.log`).
Changes to the files in `deploy/*.service`, `*.timer` or the Caddyfile are not applied by the script:
copy them again when a release changes them. Delete old folders in `/opt/rms/releases` now and then.

### When an update fails

The previous release is running again. Read the log, and remove `/opt/rms/releases/<tag>` before retrying.

- **Stopped before migrations:** nothing else to do.
- **A migration failed:** `cd /opt/rms/releases/<tag> && sudo deploy/run.sh npx prisma migrate status` names
  it. Undo whatever part of it was applied, then run
  `sudo deploy/run.sh npx prisma migrate resolve --rolled-back <name>`. Until then later updates are refused.
- **Migrations ran and the old release misbehaves:** stop the app (`sudo systemctl stop rms`), restore the
  dump the update made into a new database (below), point `DATABASE_URL` at it and start the app.
  Anything entered after that dump is lost, so decide quickly and note what was entered since.

## Backups and restore

`rms-backup.timer` runs [backup.sh](../deploy/backup.sh) at 21:30 India time: 30 daily and 12 monthly
dumps, copied to `BACKUP_REMOTE`. A run without an off-machine copy fails. Settings shows the last
success and warns after 36 hours.

**Failure alert:** create a check at a cron monitor such as healthchecks.io (period 1 day, grace 3
hours, email notification) and put its URL in `BACKUP_PING_URL`. A good backup calls it; a failed one
calls `<url>/fail`, and the monitor also alerts when no call arrives, for example when the server is
off. Test it once with `sudo deploy/run.sh curl -fsS "<url>/fail"` and see that the email arrives.
Details of a failure: `journalctl -u rms-backup`.

**Restore drill** (before go-live, then every few months):

```sh
sudo ls /var/backups/rms/daily
cd /opt/rms/current
sudo deploy/run.sh deploy/restore.sh /var/backups/rms/daily/<newest>.dump rms_drill
# compare the printed counts with the app, then:
sudo -u postgres dropdb rms_drill
```

**After losing the server:** do a first install up to the build, then fetch the dumps, restore into a new
database and point `DATABASE_URL` at it:

```sh
sudo deploy/run.sh bash -c 'rclone copy "$BACKUP_REMOTE" "$BACKUP_DIR"'
sudo deploy/run.sh deploy/restore.sh /var/backups/rms/daily/<newest>.dump rms_restored
```

## Monitoring

- `/api/health` checks the database connection. Point a free uptime monitor (e.g. UptimeRobot) at it.
- Logs: `journalctl -u rms`.
