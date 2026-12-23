# Security

**Never stored:** OTP, UPI or ATM PIN, bank passwords, fingerprints, full Aadhaar. AEPS records take at most the last 4 digits. The app has no field for the others.

| Risk | What the app does |
|---|---|
| One shop seeing another's books | The shop comes from the login, never from the phone. Every query is tied to it, ids sent by a phone are looked up in that shop first, and `tests/shops.test.ts` compares everything a second shop can read before and after the first one works |
| Anyone can sign up | Each sign-up gets its own empty shop. One email is one account; 10 sign-ups an hour from one address, 100 in all. The very first sign-up gets shop 1, which also controls the server's backups |
| Guessing passwords | scrypt hashes; 5 wrong tries lock the account for 15 minutes; 20 from one address stop that address |
| Stolen session | Random token kept only as a hash, `HttpOnly` + `Secure` + `SameSite=Lax` cookie, 30 days; owner or user can end other phones |
| Another site using the cookie | Every write checks `Origin`; 403 otherwise |
| Staff asking the API directly | Permission is checked on the server for each command, report, query and file. Cost and profit are not sent to phones that may not see them. Refusals are logged and shown to the owner |
| Bad input | zod on every command, parameterised SQL everywhere, request size and rate limits |
| Files | Stored outside the public folder with random names; real content decides the type (JPG, PNG, WebP, PDF, 5 MB); an operator can open papers of his own jobs only; each opening is logged; removed after 180 days (setting) |
| Formula in an Excel/CSV export | Neutralised in CSV |
| Page injection | Content-Security-Policy, no framing, `nosniff`, no HTML from data |
| Backups | Hold every shop, so only shop 1 can make or download them. AES-256-GCM with `BACKUP_KEY`; a changed file or a wrong key is refused |
| Lost phone | Optional PIN (5 wrong tries → login again); logout clears the phone's copy; the owner can end the session remotely |

## Know this

- The PIN stops a passer-by. It does not encrypt the data on the phone; use the phone's own screen lock as well.
- A phone that is offline keeps its copy until it next connects, even if its session was ended.
- Rate limits live in the server's memory: right for one server, not for several.
- The app trusts `X-Forwarded-For` from its proxy. Do not expose the Node port directly to the internet.
- Voice uses the browser's own speech service, which may send the sound to its maker (Google for Chrome).
- Emails are not verified (the app sends no mail), so someone can sign up with an address that is not theirs, and there is no "forgot password" mail.
- Accounts made before emails came in still open with their mobile number until an email is added in Settings.
- No outside security audit has been done.

If a phone is lost: Settings → PIN और पासवर्ड → end other phones, then change the password. If `BACKUP_KEY` leaks, change it and take a new backup; old files still open only with the old key.
