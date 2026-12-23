# Deployment, backup and rollback

**State:** the production build (`pnpm build` + `pnpm start`) was run and tested on Windows with MySQL 8.0. The Docker files and the Hostinger steps are written but have **not** been run: no Docker or server access was available. Try them on a test address first.

## 1. What you need

- Node 22.12+ or 24, MySQL 8 / MariaDB 10.6+, a domain with HTTPS. Without HTTPS phones block the camera, voice, install and offline use, and the login cookie is not kept.
- Two folders **outside** the app folder, for files and backups.

## 2. Settings (environment variables)

| Name | Needed | Meaning |
|---|---|---|
| `DB_HOST` | yes | `127.0.0.1`, or the host the panel shows |
| `DB_PORT` | no | 3306 if left out |
| `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | yes | full names as the panel shows them. The password may hold any character. A single `DATABASE_URL` is read only when no `DB_` value is set |
| `BACKUP_KEY` | yes | 16+ letters. **Without it no backup can be made or opened.** Keep a copy on paper |
| `CRON_SECRET` | yes | 16+ letters for the daily job |
| `BACKUP_DIR` | yes | folder for backups, outside the app folder |
| `STORAGE_DIR` | no | only for photos added before December 2026. Photos and papers are now kept in the database, so a new version cannot wipe them |
| `DATABASE_SSL`, `DATABASE_POOL` | no | `true` for a remote database; number of connections (8) |

Make a long random text: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## 3a. Hostinger: Node.js web app

1. hPanel → Databases → make a MySQL database and user.
2. hPanel → Websites → Node.js app → connect this GitHub repository, branch `main`. The build uses Webpack because Turbopack needs a newer Linux than Hostinger's. Build `pnpm install && pnpm build`, start `pnpm start`, Node 22 or 24. The panel runs the pnpm version named in `package.json`; keep it on pnpm 10, because the panel cannot start pnpm 11 or 12.
3. Put the settings above in the app's environment variables.
4. Make the tables once, over SSH in the app folder: `pnpm db:migrate` with the `DB_` values set. If there is no SSH, run it from your own computer with remote MySQL allowed for your address, then turn remote access off again.
   Without SSH you can also import `database/apni_dukaan.sql` and then `database/migrations/002_business_engine.sql` in phpMyAdmin.
5. Turn on SSL for the domain, open it, and make the owner account **at once**.
6. hPanel → Cron jobs, every 6 hours:
   `curl -fsS -X POST -H "Authorization: Bearer CRON_SECRET" https://your-domain/api/cron`
   It does its work once a day; extra calls do nothing. If it is not set up, the first person to open the app each day triggers it.

Panel names change; look for the nearest match. Shared plans may not keep a Node app running or may not offer Node 22: then use a VPS.

## 3b. VPS without Docker

```
git clone https://github.com/dhania2000/grocery_shop && cd grocery_shop
corepack enable && pnpm install --frozen-lockfile
# put the settings in /etc/apni-dukaan.env (chmod 600)
set -a; . /etc/apni-dukaan.env; set +a
pnpm db:migrate && pnpm build
```

`/etc/systemd/system/apni-dukaan.service`:

```
[Unit]
After=network.target mysql.service
[Service]
WorkingDirectory=/srv/grocery_shop
EnvironmentFile=/etc/apni-dukaan.env
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=always
User=dukaan
[Install]
WantedBy=multi-user.target
```

Nginx: `proxy_pass http://127.0.0.1:3000;` with `proxy_set_header Host $host; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto https; client_max_body_size 8m;`. HTTPS: `certbot --nginx -d your-domain`.

## 3c. Docker

Put `DB_PASSWORD`, `BACKUP_KEY` and `CRON_SECRET` in `.env`, then `docker compose up -d`. It starts MySQL, the app (which updates its tables first) and the daily job. Put an HTTPS proxy in front of port 3000.

## 4. Watch it

- `GET /api/health` → 200 `{ok:true}`, or 503 when the database is away. Point any free uptime service at it.
- If the database cannot be used, the login page says why (wrong password, wrong name, no tables, no answer).
- Errors go to the app's normal output (`journalctl -u apni-dukaan`, `docker compose logs app`, or the panel's log).
- A failed backup makes a notice in the app.

## 5. Backup

- One encrypted `.adb` file each day with every table and every stored file. The newest 14 are kept (setting).
- By hand: Settings → बैकअप, or `pnpm backup`.
- **A backup on the same server is not enough.** Download one every week and keep it elsewhere.

## 6. Restore

Restore only works into an **empty** database, so live data cannot be overwritten by mistake.

1. Check the file: `BACKUP_KEY=… pnpm restore file.adb --check`
2. Make a new empty database and an empty `STORAGE_DIR`.
3. `DB_NAME=…new… BACKUP_KEY=… STORAGE_DIR=… pnpm restore file.adb` (it makes the tables itself)
4. Point the app to the new database, restart, then Reports → हिसाब की जाँच → जाँच करें. All must show ✓.

Practise this once before going live, and every few months.

## 7. New version and rollback

1. `pnpm backup` first. 2. `git pull`, `pnpm install --frozen-lockfile`, `pnpm db:migrate`, `pnpm build`, restart. 3. Check `/api/health`, make and cancel a small bill.

Going back: `git checkout <old commit>`, install, build, restart. The product library (`003`) adds its own tables on the first start, so on Hostinger nothing has to be run by hand. Migrations only add things, so older code normally still runs. If the data itself is wrong, restore the backup from step 1 into a new database. Entries made after that backup must be written again.
