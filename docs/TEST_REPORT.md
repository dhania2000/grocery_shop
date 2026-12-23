# Test report

Run on 23 December 2026, Windows 11, Node 24, MySQL 8.0, Microsoft Edge.

| Check | Result |
|---|---|
| Type check (`pnpm typecheck`) | no errors |
| Unit and database tests (`pnpm test`) | 113 of 113 passed |
| Browser tests on the production build (`pnpm test:e2e`) | 12 of 12 passed |
| Production build | passed |

Database tests run against a real MySQL, not a stand-in. After each file the books are checked: debits = credits, and customer, supplier, stock, cash, bank and wallet balances equal their ledgers.

## Required scenarios

| # | Scenario | Test |
|---|---|---|
| 1 | 2 kg sugar at ₹45 | grocery: 1 |
| 2 | ₹20 of sugar | grocery: 2 |
| 3, 4 | Credit, then repayment | grocery: 3 + 4 |
| 5 | Monthly account → ₹1,600 | grocery: 5 |
| 6 | Mixed payment | grocery: 6 |
| 7, 8 | Bulk purchase; old profit stays | grocery: 7 + 8 |
| 9, 10 | AEPS withdrawal and settlement | money: 9 + 10; browser: online work |
| 11 | Bank to wallet | money: 11 |
| 12 | Service with ₹50 pass-through | money: 12 |
| 13 | Failed and reversed banking entry | money: 13 |
| 14, 15 | Offline bill; sent many times | grocery: 14 + 15; browser: a day in the shop (real offline reload) |
| 16 | Salesman asks the API for cost and profit | access: 16; browser: a salesman |
| 17 | Cash closing ₹13,500 | money: 17 |
| 18 | Owner drawings | money: 18 |
| 19 | Sales return | grocery: 19 |
| 20 | Two customers with one name | words: two people with one name; browser: the assistant asks first |
| 21 | Someone else's papers: refused and logged | access: 21 uploads |
| 22 | Two phones sell the last packet | grocery: 22 |
| 23 | Books are sound | end of grocery, money and access |
| 24 | Backup restored into an empty database | access: 24 |

The browser tests also open every screen at 390 px and check for errors, sideways scrolling and buttons under 44 px.

## Product library

| Acceptance test | Where |
|---|---|
| 1, 2 Sugar and all its types | library: the shared library; browser: zlibrary |
| 3, 13 Activate a variant; own price | library: 3–13; browser |
| 4, 5, 6, 7 New type, packaged variant, parent, plain item | library: own type…; browser (type made offline) |
| 8, 9, 10, 11, 12 250 g, ₹20, one packet; separate stock; no extra stock rows | library: 250 g, 20 rupees…; browser |
| 14 Search and spoken sentences | library: 14; words |
| 15 Other shops | library: 15 and 19; shops |
| 16, 17 Old bills; archived items | library: 16, 17 and 19 |
| 18 Phone 360 and 390, tablet 820, computer 1366 | browser: zlibrary |
| 19 Roles | library: 15 and 19 |
| 20 Everything from before | all other tests |

## Large catalog, quick setup, deleting, drawer (24 December 2026)

| What | Where |
|---|---|
| Catalog size, no name twice, no medicine, eggs hidden, search and its speed | setup-shop |
| Starter pack: nothing priced or stocked by itself, no second copy, other shops untouched; prices and stock in bulk | setup-shop, browser: zsetup |
| A new edition of the list keeps the shops' links and own names | setup-shop |
| Deleting and bringing back items, customers, suppliers; cancelling a khata entry or payment; own kinds, services, companies, accounts, rates, roles | remove, browser: zsetup |
| Bills, reports and books stay the same after a delete; offline bills of a deleted item still get in | remove |
| Drawer: changing its sum with a reason, closing, opening again | remove, money, browser: zcash |
| Prompt list equals the catalog; every published photo exists in three sizes | library |

## Speed

3,000 items, 3,000 customers, 6,000 bills, on the development computer: full pull 75 ms (3 MB before compression), one bill 7 ms, one report 13 ms. A small server and a cheap phone will be slower; that was not measured.

## Not tested

Real microphone and spoken Hindi (the text-to-command step is tested), real phones and iPhone, thermal printers, screen readers, Docker, Hostinger, MariaDB, several people working for days, and an outside security test.
