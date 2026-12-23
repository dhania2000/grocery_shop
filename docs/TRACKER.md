# Implementation tracker

✓ done · ◐ partly · – not needed · ✗ not built. **Tests:** D = database tests, B = browser tests, U = unit tests, L = opened in the browser test, its actions not tested automatically.

| Feature | Status | Screens | Server | Database | Permission | Tests | Outside link | Blocker or note |
|---|---|---|---|---|---|---|---|---|
| Owner setup, login, sessions, PIN | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | Fingerprint login (WebAuthn) not built |
| Home, simple / advanced view | ✓ | ✓ | – | – | ✓ | B | – | |
| Items: add, edit, photo, voice form, categories | ✓ | ✓ | ✓ | ✓ | ✓ | U D B | – | |
| Product library: parent, type, variant; own additions; repacking; shared-list approval; family reports | ✓ | ✓ | ✓ | ✓ | ✓ | U D B | – | 10 of 321 photos exist; AI photos not connected |
| Items: Excel/CSV in and out, bulk price, offer | ✓ | ✓ | ✓ | ✓ | ✓ | L | – | |
| Billing by weight, amount, piece; held bills | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Returns, cancelled bills | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | |
| Receipts 58/80 mm, A4, WhatsApp text | ✓ | ✓ | – | – | – | L | browser print | Direct Bluetooth/ESC-POS not built |
| Customers, special price, merge | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Temporary udhar, monthly account | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Statement, reminder | ✓ | ✓ | ✓ | ✓ | ✓ | L | WhatsApp link | Automatic sending needs a paid API |
| Stock, count, loss, batch, expiry | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | |
| Suppliers, purchases, returns, orders | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | Reading a bill from its photo (OCR) not built |
| Services, job cards, status, refund | ✓ | ✓ | ✓ | ✓ | ✓ | D B | ✗ | No official E-Mitra / CSC API access |
| Customer documents | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | |
| AEPS and banking records | ✓ | ✓ | ✓ | ✓ | ✓ | D B | ✗ | Record keeping only; needs a provider contract |
| Settlement, commission, rates, wallets | ✓ | ✓ | ✓ | ✓ | ✓ | D B | ✗ | |
| Cash drawer with denominations | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Bank, UPI, transfers, statement matching | ✓ | ✓ | ✓ | ✓ | ✓ | D | ✗ | Statement file by hand; UPI QR on the bill not built |
| Expenses, repeating reminders | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | |
| Double-entry books, month closing | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Profit and loss, balance sheet, 54 reports | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | Every report is run in a test |
| GST settings and reports | ◐ | ✓ | ✓ | ✓ | ✓ | D | ✗ | Summaries only; no filing or e-invoice. Ask your accountant |
| Staff, roles, audit log | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Voice search in every search box | ✓ | ✓ | – | – | – | U | browser speech | Not tried with a real microphone |
| Voice assistant with confirmation | ✓ | ✓ | ✓ | – | ✓ | U B | browser speech | Tested by typing the sentence |
| Notices and reminders in the app | ✓ | ✓ | ✓ | ✓ | ✓ | D | ✗ | Push, SMS and e-mail not built |
| Install, offline work, sync | ✓ | ✓ | ✓ | ✓ | ✓ | D B | – | |
| Encrypted backup and restore | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | Second copy is taken by hand |
| Old phone data import | ✓ | ✓ | ✓ | ✓ | ✓ | D | – | |
| Many shops (SaaS) | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | Each sign-up is a separate shop (`tests/shops.test.ts`); no plans or billing |
| Second language | ✗ | ✗ | – | – | – | – | – | Hindi only |
| Docker, Hostinger | ◐ | – | ✓ | ✓ | – | ✗ | – | Written, not run |
