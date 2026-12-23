# Architecture

## Shape

```mermaid
flowchart LR
  subgraph Phone["Phone / computer (PWA)"]
    UI[Screens] --> DX[(IndexedDB copy + outbox)]
    DX --> SY[Sync]
    SW[Service worker: app files only]
  end
  SY -- "POST /api/command" --> EN[Command engine]
  SY -- "GET /api/pull" --> PU[Pull: only what the role may see]
  EN --> DB[(MySQL)]
  PU --> DB
  CR[Scheduler] -- "POST /api/cron" --> DA[Reminders, clean-up, encrypted backup]
  DA --> DB
```

One Next.js 16 app serves the screens and the API. There is no second admin app.

| Folder | Holds |
|---|---|
| `app/` | pages, API routes, login and staff actions |
| `components/screens/` | one file per area of the shop |
| `lib/core.ts`, `lib/money.ts` | rules used by both phone and server: prices, amount-to-weight, commission |
| `lib/sync.ts`, `lib/actions.ts`, `lib/db.ts` | the phone's copy, the outbox, instant local effects |
| `lib/voice.ts`, `lib/search.ts` | Hindi numbers and commands, spelling-tolerant search |
| `lib/server/engine.ts` | one transaction per command: permission, validation, journal, stock |
| `lib/server/commands/` | what each command does |
| `database/` | base schema and migrations |

## Commands

Every change is `{ id, type, payload, at }`. The phone makes `id` once; the server stores the result under it, so sending the same command again returns the first answer and changes nothing. The new record gets the same uuid.

For each command the server: checks the login and permission, validates with zod, takes the shop's write lock, posts the records, posts one balanced journal entry, moves stock, then commits everything or nothing. The browser's prices, balances and roles are never trusted; where the shop allows a price change, the right to do it is checked.

## Offline

- Bills, udhar, payments, customers, expenses and similar daily work are written to IndexedDB with their effect shown at once, then sent in order when the internet returns.
- Work that needs the server's agreement (settlements, closing the drawer, returns, imports, staff) needs internet and says so.
- If the server refuses an offline entry, it is shown under "भेजना बाकी" with the reason; it is never dropped silently.
- Two phones selling the last packet: both sales really happened, so both are kept, stock goes to the allowed limit and the owner is told.
- Entries older than 60 days are refused. The phone keeps 45 days of bills and 180 days of khata; older ones are in reports.

## Accounting rules

- Money is whole paise. Quantity is whole grams, millilitres or pieces.
- Stock is perpetual, valued at moving weighted average. Freight and discounts enter the cost; free goods lower it. Each sale keeps the cost of its own day.
- Posted records are never deleted. A mistake is reversed or adjusted with a reason.
- Withdrawing AEPS money is not a sale: cash goes down, "company owes us" goes up. Commission is income only when it is received or verified.
- Government fees collected for a customer are a liability until they are paid, never income.
- Moving money between cash, bank and wallet, owner's money and equipment never touch the running profit.
- An item with no known cost is flagged, so profit is not overstated in silence.
- A closed month accepts no entries. `Books → जाँच करें` proves debits = credits and that khata, supplier, stock, cash, bank and wallet balances equal their ledgers.

| Codes | Accounts |
|---|---|
| 1000 1010 1020 1030 | Cash, bank, UPI, wallets |
| 1100 / 2010 | Customers owe / customer advance |
| 1105 1110 1190 | Service dues, provider settlement, cash difference under review |
| 1200 1300 1310 1320 1400 | Stock, supplier advance, GST input, TDS, equipment |
| 2000 2020 2030 2040 | Suppliers, government fees held, GST payable, refunds payable |
| 3000 3010 3900 | Capital, drawings, opening balances |
| 4000 4100–4130 4200 4300 4900 | Sales, service income, commission, customer charges, other income |
| 5000 5100–5160 5200–5500 | Cost of goods, expenses, stock loss, cash shortage, bad debt, bank charges |

## Where this differs from the written specification

| Asked | Built | Why |
|---|---|---|
| Prisma + PostgreSQL | MySQL 8 with `mysql2` and numbered SQL migrations | The app already ran on MySQL, which ordinary Hostinger plans offer. Row locks, constraints and transactions are used in the same way. |
| Separate API server / Redis queue | Same Next.js server; daily work through `/api/cron` | One server, small shops. Fewer things to run and pay for. |
| Signed file links | Login and permission checked on every file request | A copied link is useless to someone else, and access ends at once when a role changes. |
| Language files | Hindi text sits in the screens | Hindi is the only language. A second language needs the text moved out first. |
| Virtualised lists | Lists show 40–60 rows, then "और दिखाएँ" | Simpler, and enough on cheap phones. |
