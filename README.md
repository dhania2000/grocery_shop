# अपनी दुकान (Apni Dukaan)

A Hindi-first shop app for a village grocery shop that also does CSC / E-Mitra work and AEPS cash withdrawal.
One app for the owner and the staff; each person sees only what their role allows. It works on a phone, a tablet and a computer, and keeps billing when the internet is gone.

- **Shop**: photo-based billing by weight, amount or piece, held bills, returns, special prices, receipts (58/80 mm, A4, WhatsApp text). No barcode anywhere.
- **Khata**: short-term udhar and monthly accounts kept apart, payments, statements, reminders.
- **Stock**: add items by typing, voice, photo or Excel; purchases, suppliers, counting, expiry, loss.
- **Services**: job cards for online work, documents, AEPS records, wallets, settlements, commission.
- **Money**: cash drawer with denominations, banks, expenses, double-entry books, 54 reports.
- **Voice**: a mic on every search box, and an assistant that always asks before it saves.

## Start on your computer

Needs Node 22.12+ or 24, pnpm 10 and MySQL 8 (or MariaDB 10.6+).

```
pnpm install
copy .env.example .env.local      # fill in the DB_ lines
pnpm db:migrate                   # needs the same DB_ values in the environment
pnpm dev
```

Open http://localhost:3000. Sign up to make a shop; every sign-up gets its own shop with separate books. There is no default password.
On a live server sign up yourself first: the first account gets shop 1, which also controls the backups of the whole server.

## Tests

```
set TEST_DATABASE_URL=mysql://root@127.0.0.1:3306     # a throwaway server: the tests drop and create ad_test_* databases
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e                                          # uses the installed Edge; E2E_CHANNEL=chrome for Chrome
```

## Documents

| For | Read |
|---|---|
| Owner and staff | [हिंदी में तरीका](docs/USER_MANUAL_HI.md) |
| Putting it on a server, backup, restore, rollback | [Deployment](docs/DEPLOYMENT.md) |
| What is done and what is not | [Tracker](docs/TRACKER.md), [Limits, integrations, backlog](docs/LIMITS_AND_BACKLOG.md) |
| Before going live | [Readiness checklist](docs/READINESS.md) |
| Developers | [Architecture and accounting](docs/ARCHITECTURE.md), [API](docs/API.md), [Database](docs/DATABASE.md) |
| Security and roles | [Security](docs/SECURITY.md), [Permissions](docs/PERMISSIONS.md) |
| Proof | [Test report](docs/TEST_REPORT.md) |
