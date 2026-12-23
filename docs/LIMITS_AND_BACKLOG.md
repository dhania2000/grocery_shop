# Known limits, outside links, and backlog

## Limits

- One person belongs to one shop. Hindi only.
- Phones need HTTPS. Voice needs Chrome (or another browser with speech) and internet.
- Closing the drawer, returns, settlements, imports, reports and staff changes need internet.
- The phone downloads its whole allowed copy when something changes (about 3 MB before compression for a very big shop).
- The phone holds 45 days of bills (up to 1,500) and 180 days of khata (up to 6,000 lines). Reports have everything.
- PDF is made with the browser's "Save as PDF".
- GST pages are summaries for an accountant, not a return.
- Sample items and prices come with a new shop so that billing can be tried at once. Change or switch them off.
- Accessibility was built in (large text, 48 px buttons, labels, keyboard) but not tested with a screen reader.

- Product library: 785 parents, 2,292 types and 6,466 sizes come with it (`CATALOG_REPORT.md`), but only 100 of the 2,918 photos exist (`IMAGE_MANIFEST.md`). The rest are marked as sample or pending in the app.
- The app has no "make a photo with AI" button: it needs an image service, its key and money for every photo. The library's own photos can be made in batches on a computer with `scripts/product-images.mjs`; its paid step has not been run or tested against the real service.
- Deleting, bringing back, cancelling a khata entry, setting up from a starter pack and changing the drawer's sum need internet.
- A brand has no record of its own. It is removed by clearing the brand on the item.
- Items with history are taken out of the shop, not erased: old bills and books need them.
- Repacking (loose ⇄ packets), sending an item for the shared list and approving it need internet. Adding parents, types, variants, prices and opening stock works offline.
- Library reports count goods before the discount given on the whole bill.
- "Shared list" requests are decided by the first shop's owner; there is no separate reviewer account.

## Outside links that are not connected

Nothing in the app pretends to be connected. Each has a hand-written record in its place.

| Link | Works today | Needed to connect |
|---|---|---|
| E-Mitra, CSC | Job card with application number and status by hand | Official kiosk/VLE API permission and documents from the department |
| AEPS, DMT, recharge, bill payment | Entry after doing it on the company's portal | Contract and KYC with a licensed provider, its API keys, a fixed server address, certified device |
| Commission feed | Rates and settlement by hand | The provider's settlement report API |
| Bank | CSV/Excel statement upload | Account aggregator or bank API contract |
| UPI payment check | "UPI" is chosen by hand | Payment gateway account and its webhook |
| WhatsApp | Opens WhatsApp with the text ready | Business API account and approved templates |
| SMS | – | SMS company, DLT registration, templates |
| Push notices | Inside the app | VAPID keys and a sending job |
| Product photos by AI | Camera, gallery, 10 photos that came with the app | An image service, its API key and the owner's consent to the cost |
| Bill reading (OCR) | Photo is kept with the purchase | An OCR service and the owner's consent to send bills |

## Backlog, in suggested order

1. Trial in the real shop for two weeks on the cheapest phone in use; fix what people find hard.
2. UPI QR with the amount on the bill.
3. Automatic second copy of the backup in other storage.
4. Download only what changed instead of the whole copy.
5. Bluetooth thermal printing.
6. Push notices; then SMS/WhatsApp when an account exists.
7. Fingerprint login.
8. Bill reading from a photo.
9. GST return files, checked with an accountant.
10. One owner with several shops, more than one language, email verification and password reset by mail.
