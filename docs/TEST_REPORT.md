# Test report

Run on 23 December 2026, Windows 11, Node 24, MySQL 8.0, Microsoft Edge.

| Check | Result |
|---|---|
| Type check (`pnpm typecheck`) | no errors |
| Unit and database tests (`pnpm test`) | 79 of 79 passed |
| Browser tests on the production build (`pnpm test:e2e`) | 6 of 6 passed |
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

## Speed

3,000 items, 3,000 customers, 6,000 bills, on the development computer: full pull 75 ms (3 MB before compression), one bill 7 ms, one report 13 ms. A small server and a cheap phone will be slower; that was not measured.

## Not tested

Real microphone and spoken Hindi (the text-to-command step is tested), real phones and iPhone, thermal printers, screen readers, Docker, Hostinger, MariaDB, several people working for days, and an outside security test.
