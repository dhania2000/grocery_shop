# Before going live

## Done and checked here

- [x] All required scenarios pass; books agree after each
- [x] Production build runs; every screen opens on phone size without errors
- [x] Offline bill syncs once
- [x] Backup restored into an empty database with the same books
- [x] No default password; no secrets in the code; server checks every permission

## To do on the real server

- [ ] HTTPS address works; port 3000 is not open to the internet
- [ ] All settings filled; `BACKUP_KEY` also written on paper
- [ ] `STORAGE_DIR` and `BACKUP_DIR` are outside the app folder
- [ ] `pnpm db:migrate` ran; `/api/health` says `ok`
- [ ] Owner account made straight away
- [ ] Daily job added; a backup appears the next day
- [ ] One backup downloaded and restored for practice
- [ ] Uptime check on `/api/health`

## To do in the shop

- [ ] Sample prices replaced, stock counted, opening udhar and cash entered
- [ ] Staff accounts made, each with the right role
- [ ] Voice, camera and printing tried on the shop's own phones and printer
- [ ] A week alongside the paper book, totals compared each evening
- [ ] GST settings checked by an accountant
- [ ] Customers asked before their papers are kept or messages sent
