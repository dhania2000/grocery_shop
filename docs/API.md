# API

All routes need the login cookie unless noted. Answers are JSON; errors are `{ "error": "हिंदी संदेश" }` with 400 (wrong input), 401 (not logged in), 403 (not allowed), 429 (too fast) or 500.

| Route | Does | Needs |
|---|---|---|
| `POST /api/command` | Runs 1–50 commands in order | per command, below |
| `GET /api/pull?rev=` | The data this user may keep on the phone; `unchanged` when nothing is new | login |
| `GET /api/report` | List of reports; with `key`, `from`, `to`, `id` one report; `format=xlsx` or `csv` downloads it | per report; download needs `data.export` |
| `GET /api/query?kind=` | `integrity`, `accounts`, `periods`, `roles`, `job`, `backups`, `devices` | per kind |
| `POST /api/upload` | `file` + `kind` (`product`, `customer`, `logo`, `bill`, `document`) | per kind |
| `GET /api/files/:id` | One file | per kind; documents need `document.view` and own job |
| `POST /api/backup`, `GET /api/backup?id=` | Make / download an encrypted backup | `backup.manage` |
| `POST /api/cron` | Daily work, at most once per Indian day | `Authorization: Bearer CRON_SECRET`, no login |
| `GET /api/health` | `{ ok, library, build }` (library = its tables are ready), or 503 when the database is away | open |

Login, logout, owner setup, passwords and staff accounts are Next.js server actions in `app/actions/`.

## Command

```json
{ "commands": [ { "id": "uuid made by the phone", "type": "credit.add", "at": 1766500000000,
  "payload": { "customerUuid": "…", "paise": 5000 } } ] }
```

Answer: `{ "results": [ { "id", "ok": true, "data" } ] }` or `{ "id", "ok": false, "error" }`. The same `id` again gives the same answer and changes nothing. All money is in paise.

| Type | Any one of | Payload (`?` = optional) |
|---|---|---|
| `sale.create` | sale.create | lines: [{productUuid?, name, qtyBase, qtyLabel, byAmount?, unitPricePaise, discountPaise?, free?, costPaise?}]; billDiscountPaise?: integer; payments?: [{method, accountId?, paise}]; customerUuid?: uuid / null; dueDate?: string / null; note?: string / null; cashReceivedPaise?: integer / null; igst?: boolean |
| `sale.return` | sale.return | saleUuid: uuid; items: [{index, qtyBase, restock?}]; refund: {method, accountId?} / {method}; reason?: string / null |
| `sale.void` | sale.void | saleUuid: uuid; reason: string |
| `customer.save` | customer.manage | uuid?: uuid / null; name: string; nickname?: string / null; mobile?: string,null; village?: string / null; address?: string / null; type?: udhar｜monthly; creditLimitPaise?: integer; openingPaise?: integer; paymentCycle?: none｜weekly｜monthly｜harvest｜custom; billingDay?: integer / null; notes?: string / null; photo?: string / null; reminder?: boolean; whatsappConsent?: boolean |
| `credit.add` | credit.create | customerUuid: uuid; paise: integer; note?: string / null; dueDate?: string / null; khata?: temporary｜monthly |
| `credit.collect` | credit.collect | customerUuid: uuid; tender: {method, accountId?, paise}; khata?: temporary｜monthly; entryUuids?: [uuid]; note?: string / null |
| `credit.adjust` | credit.write_off | customerUuid: uuid; kind: write_off｜increase｜decrease; paise: integer; reason: string |
| `credit.to_monthly` | credit.create | customerUuid: uuid |
| `customer.merge` | credit.write_off | fromUuid: uuid; intoUuid: uuid; reason: string |
| `statement.close` | customer.manage | customerUuid: uuid; from: string; to: string |
| `customer.price` | sale.price_override | customerUuid: uuid; productUuid: uuid; pricePaise: integer / null |
| `message.log` | customer.manage, service.manage | customerUuid?: uuid / null; mobile: string; template: string; body: string |
| `product.save` | product.manage | uuid?: uuid / null; nameHi: string; nameEn?: string / null; category?: string; subcategory?: string / null; mode: weight｜volume｜packed; unit?: string / null; brand?: string / null; description?: string / null; pricePaise: integer; costPaise?: integer; mrpPaise?: integer / null; wholesalePaise?: integer / null; minStock?: number; reorderQty?: number; openingStock?: number; taxConfigId?: integer / null; hsn?: string / null; trackExpiry?: boolean; favorite?: boolean; active?: boolean; aliases?: [string]; image?: string / null; packLabel?: string / null; packQty?: number / null; supplierUuid?: uuid / null |
| `group.save` | product.manage | uuid?: uuid / null; level: parent｜type; parentUuid?; nameHi; nameEn?; roman?; aliases?: [string]; category; description?; image?; mode?; active?. On a shared row it changes only this shop's copy |
| `product.group` | product.manage | items: [{productUuid, groupUuid / null}]. Changes the place only |
| `stock.repack` | stock.adjust | fromUuid; fromQty; toUuid; toQty; note?. Same family and unit only |
| `library.propose` | product.manage | groupUuid? or productUuid? |
| `library.decide` | settings.manage in the first shop | id; approve: boolean; note? |
| `product.import` | product.manage | rows: [{uuid?, nameHi, nameEn?, category?, subcategory?, mode, unit?, brand?, description?, pricePaise, costPaise?, mrpPaise?, wholesalePaise?, minStock?, reorderQty?, openingStock?, taxConfigId?, hsn?, trackExpiry?, favorite?, active?, aliases?, image?, packLabel?, packQty?, supplierUuid?}] |
| `product.bulk` | product.manage | uuids: [uuid]; percent?: number; category?: string / null; active?: boolean; favorite?: boolean |
| `product.offer` | product.manage | productUuid: uuid; pricePaise: integer; until: string |
| `stock.adjust` | stock.adjust | productUuid: uuid; change: number; reason: damage｜expiry｜theft｜own_use｜correction｜other; note?: string / null |
| `stock.count` | stock.adjust | items: [{productUuid, counted}]; note?: string / null |
| `supplier.save` | purchase.manage, supplier.pay | uuid?: uuid / null; name: string; contact?: string / null; mobile?: string,null; village?: string / null; gstin?: string / null; termsDays?: integer; openingPaise?: integer; notes?: string / null |
| `supplier.pay` | supplier.pay | supplierUuid: uuid; tender: {method, accountId?, paise}; note?: string / null; referenceNo?: string / null |
| `purchase.create` | purchase.manage | supplierUuid?: uuid / null; lines: [{productUuid, qtyBase, freeQtyBase?, linePaise, qtyLabel?, batchNo?, mfgDate?, expiryDate?, taxPaise?}]; discountPaise?: integer; freightPaise?: integer; otherPaise?: integer; payments?: [{method, accountId?, paise}]; invoiceNo?: string / null; dueDate?: string / null; orderUuid?: uuid / null; attachmentId?: integer / null; note?: string / null |
| `purchase.return` | purchase.manage | purchaseUuid: uuid; productUuid: uuid; qtyBase: number; amountPaise: integer; refund: {method, accountId?} / {method}; reason?: string / null |
| `order.create` | purchase.manage | supplierUuid: uuid; items: [{productUuid, qtyBase}]; expectedDate?: string / null; note?: string / null |
| `order.cancel` | purchase.manage | orderUuid: uuid |
| `job.create` | service.manage | serviceId: integer; applicant: string; mobile?: string,null; customerUuid?: uuid / null; govtFeePaise: integer; portalPaise?: integer; chargePaise: integer; otherPaise?: integer; payments?: [{method, accountId?, paise}]; toKhata?: boolean; documents?: [{name, received}]; expectedDate?: string / null; assignedTo?: integer / null; urgent?: boolean; applicationNo?: string / null; note?: string / null; expectedCommissionPaise?: integer |
| `job.update` | service.manage | jobUuid: uuid; applicationNo?: string / null; expectedDate?: string / null; followupDate?: string / null; note?: string / null; assignedTo?: integer / null; urgent?: boolean; documents?: [{name, received}] |
| `job.status` | service.manage | jobUuid: uuid; status: received｜documents_pending｜prepared｜submitted｜payment_pending｜in_progress｜objection｜approved｜rejected｜completed｜ready｜delivered｜cancelled｜refund_pending｜refunded; note?: string / null; applicationNo?: string / null |
| `job.collect` | service.manage | jobUuid: uuid; tender: {method, accountId?, paise} |
| `job.pay_fee` | service.manage | jobUuid: uuid; tender: {method, accountId?, paise}; referenceNo?: string / null |
| `job.refund` | service.manage | jobUuid: uuid; amountPaise: integer; refund: {method, accountId?} / {method}; reason: string |
| `service.save` | settings.manage | id?: integer / null; nameHi: string; nameEn?: string / null; categoryId: integer; documents?: string / null; days?: integer / null; refundPolicy?: string / null; govtFeePaise: integer; portalPaise?: integer; chargePaise: integer; commissionPaise?: integer; active?: boolean |
| `banking.create` | banking.manage | type: aeps_withdrawal｜micro_atm｜aeps_balance｜aeps_deposit｜money_transfer｜recharge｜bill_payment｜other; providerId: integer; walletId?: integer / null; customerUuid?: uuid / null; customerName?: string / null; customerMobile?: string,null; last4?: string / null; amountPaise: integer; chargePaise?: integer; commissionPaise?: integer / null; paidVia?: cash｜upi; rrn?: string / null; status: success｜pending｜failed; note?: string / null |
| `banking.status` | banking.manage | txnUuid: uuid; status: success｜failed｜reversed｜disputed｜refunded; note?: string / null; refund?: {method, accountId?} |
| `banking.settle` | settlement.manage | items: [{txnUuid, principalPaise, commissionPaise}]; account: {method, accountId?}; chargesPaise?: integer; tdsPaise?: integer; referenceNo?: string / null; date?: string; note?: string / null |
| `commission.receive` | settlement.manage | jobUuid?: uuid / null; providerId?: integer / null; tender: {method, accountId?, paise}; tdsPaise?: integer; note?: string / null |
| `provider.save` | settlement.manage | id?: integer / null; name: string; type: aeps｜dmt｜micro_atm｜bill_pay｜recharge｜csc_wallet｜emitra_wallet｜other; active?: boolean |
| `rate.save` | settlement.manage | providerId: integer; txnType: string; minPaise?: integer; maxPaise?: integer / null; fixedPaise?: integer; rateBp?: integer; capPaise?: integer / null; validFrom: string |
| `cash.open` | cash.open_close | openingPaise: integer; denominations?: object; reason?: string / null |
| `cash.close` | cash.open_close | countedPaise: integer; denominations?: object; reason?: string / null |
| `cash.approve` | cash.approve | id: integer; note?: string / null |
| `cash.reopen` | cash.approve | sessionUuid: uuid; reason: string |
| `money.transfer` | account.manage, cash.approve | from: {method, accountId?}; to: {method, accountId?}; paise: integer; note?: string / null; referenceNo?: string / null |
| `money.owner` | account.manage, cash.approve | direction: in｜out; tender: {method, accountId?, paise}; note?: string / null |
| `money.adjust` | account.manage | account: {method, accountId?}; change: integer; kind: charge｜correction; reason: string |
| `account.save` | account.manage | kind: bank｜wallet; id?: integer / null; name: string; bankName?: string / null; last4?: string / null; ifsc?: string / null; upiId?: string / null; providerId?: integer / null; openingPaise?: integer; lowAlertPaise?: integer; active?: boolean |
| `statement.import` | account.manage | kind: bank｜wallet; accountId: integer; lines: [{date, paise, ref?, description?}] |
| `expense.create` | expense.create | category: string; tender: {method, accountId?, paise}; kind?: business｜personal｜capital; note?: string / null; vendor?: string / null; recurrence?: none｜monthly｜yearly; attachmentId?: integer / null |
| `expense.reverse` | cash.approve, accounting.manage | expenseUuid: uuid; reason: string |
| `journal.adjust` | accounting.manage | debit: string; credit: string; paise: integer; reason: string |
| `period.set` | accounting.manage | month: string; status: open｜closed; reason?: string / null |
| `settings.save` | settings.manage | shop?: {name, nameHi?, address?, village?, district?, pincode?, mobile?, gstin?, cscId?, emitraCode?}; settings?: object |
| `role.save` | user.manage | code?: string / null; nameHi: string; permissions: [string] |
| `notification.read` | sale.create, service.manage, report.view, product.manage, customer.manage | ids: [integer] |
| `document.retention` | settings.manage | attachmentId: integer; until?: string / null |
| `legacy.import` | settings.manage | products: [{nameHi, nameEn?, category, mode, pricePaise, costPaise, stock, minStock}]; customers: [{name, mobile?, village?, type, balancePaise}]; suppliers: [{name, mobile?, village?, balancePaise}] |
| `cash.correct` | cash.approve | expectedPaise: z.number().int(), actualPaise: paise, why: z.enum(['start', 'owner', 'difference']), reason: optText(255) |
| `product.delete` | product.manage | uuids: z.array(uuid).min(1).max(500), /** Yes: what is left on the shelf is written off as a loss. */ writeOff: z.boolean().default(false) |
| `customer.delete` | customer.manage | uuid |
| `supplier.delete` | purchase.manage, supplier.pay | uuid |
| `item.restore` | product.manage, customer.manage, purchase.manage, supplier.pay | kind: z.enum(['product', 'customer', 'supplier']), uuids: z.array(uuid).min(1).max(500) |
| `group.delete` | product.manage | uuid |
| `service.delete` | settings.manage | id |
| `provider.delete` | settlement.manage | id |
| `rate.delete` | settlement.manage | id |
| `account.delete` | account.manage | kind: z.enum(['bank', 'wallet']), id |
| `role.delete` | user.manage | code: z.string().regex(/^[a-z0-9_]{1,40}$/) |
| `credit.reverse` | credit.write_off | entryUuid: uuid, reason |
| `supplier.reverse` | supplier.pay | entryUuid: uuid, reason |
| `product.activate` | product.manage | masters: z.array(uuid).min(1).max(1000) |
| `product.fill` | product.manage | rows: z.array(z.object({ uuid, pricePaise: positive, costPaise: paise.optional(), stock: z.number().min(0).max(1e9).default(0) |

`product.save` also takes `groupUuid?`, `masterUuid?`, `netQty?`, `netUnit?`, `attrs?` (left out = unchanged); price 0 = kept but cannot be sold. `GET /api/query?kind=library` gives the shared list, `kind=library-reviews` the requests.

## Reports

| key | नाम | समूह | Needs | Also give |
|---|---|---|---|---|
| `daily_sales` | रोज़ की बिक्री | बिक्री | report.view |  |
| `monthly_sales` | महीने की बिक्री | बिक्री | report.view |  |
| `product_sales` | सामान के हिसाब से बिक्री | बिक्री | report.view |  |
| `product_profit` | सामान के हिसाब से कमाई | बिक्री | report.profit |  |
| `category_sales` | श्रेणी के हिसाब से बिक्री | बिक्री | report.view |  |
| `parent_report` | मुख्य सामान के हिसाब से | सामान का परिवार | report.profit |  |
| `type_report` | प्रकार के हिसाब से | सामान का परिवार | report.profit |  |
| `variant_report` | हर सामान की पूरी जानकारी | सामान का परिवार | report.profit |  |
| `employee_sales` | कर्मचारी के हिसाब से बिक्री | बिक्री | report.view |  |
| `method_sales` | पैसे कैसे मिले | बिक्री | report.view |  |
| `hourly_sales` | किस समय ज़्यादा बिक्री | बिक्री | report.view |  |
| `returns` | माल वापसी और रिफंड | बिक्री | report.view |  |
| `dues` | किसका उधार बाकी | ग्राहक | report.view |  |
| `advances` | ग्राहकों का जमा पैसा | ग्राहक | report.view |  |
| `credit_aging` | उधार कितना पुराना | ग्राहक | report.view |  |
| `overdue` | तारीख निकल चुका उधार | ग्राहक | report.view |  |
| `payments` | ग्राहकों से मिले पैसे | ग्राहक | report.view |  |
| `customer_statement` | ग्राहक का खाता | ग्राहक | customer.manage | customer |
| `customer_profit` | ग्राहक के हिसाब से कमाई | ग्राहक | report.profit |  |
| `stock_value` | माल और उसकी कीमत | माल | product.view_cost |  |
| `low_stock` | कम माल और मंगाने की सलाह | माल | product.manage |  |
| `expiry` | तारीख निकलने वाला माल | माल | product.manage |  |
| `stock_moves` | माल का आना-जाना | माल | product.manage |  |
| `stock_loss` | खराब / गुम माल | माल | product.view_cost |  |
| `moving` | तेज़ / धीमा / रुका माल | माल | product.manage |  |
| `purchases` | खरीद की सूची | खरीद | purchase.manage |  |
| `supplier_dues` | सप्लायर को देना बाकी | खरीद | supplier.pay |  |
| `supplier_aging` | सप्लायर का बाकी कितना पुराना | खरीद | supplier.pay |  |
| `supplier_statement` | सप्लायर का खाता | खरीद | supplier.pay | supplier |
| `supplier_compare` | किससे सस्ता मिला | खरीद | product.view_cost |  |
| `price_changes` | भाव कब बदला | खरीद | product.view_cost |  |
| `purchase_returns` | सप्लायर को वापस माल | खरीद | purchase.manage |  |
| `service_wise` | सेवा के हिसाब से काम | ऑनलाइन काम | report.view |  |
| `jobs_pending` | बाकी ऑनलाइन काम | ऑनलाइन काम | service.view_all |  |
| `operators` | कर्मचारी ने कितना काम किया | ऑनलाइन काम | report.view |  |
| `fee_check` | सरकारी फीस जमा हुई या नहीं | ऑनलाइन काम | report.view |  |
| `bank_register` | बैंक सेवा की सूची | बैंक सेवा | settlement.manage |  |
| `provider_wise` | कंपनी के हिसाब से | बैंक सेवा | settlement.manage |  |
| `unsettled` | कंपनी से आना बाकी | बैंक सेवा | settlement.manage |  |
| `bank_problems` | फेल, विवाद और रिफंड | बैंक सेवा | settlement.manage |  |
| `commissions` | कमीशन | बैंक सेवा | settlement.manage |  |
| `wallet_book` | वॉलेट का हिसाब | बैंक सेवा | account.manage | wallet |
| `bank_book` | बैंक का हिसाब | पैसा | account.manage | bank |
| `unmatched` | स्टेटमेंट से मेल नहीं खाया | पैसा | account.manage |  |
| `pnl` | नफ़ा-नुकसान | पैसा | report.profit |  |
| `balance_sheet` | क्या है, क्या देना है | पैसा | accounting.manage |  |
| `trial_balance` | ट्रायल बैलेंस | पैसा | accounting.manage |  |
| `ledger` | खाता बही | पैसा | accounting.manage | account |
| `journal` | रोज़नामचा | पैसा | accounting.manage |  |
| `cash_book` | नकद बही | पैसा | cash.approve |  |
| `cash_flow` | पैसा कहाँ से आया, कहाँ गया | पैसा | accounting.manage |  |
| `expenses` | खर्च | पैसा | report.view |  |
| `closings` | गल्ला बंद करने का रिकॉर्ड | पैसा | cash.approve |  |
| `gst_summary` | GST का जोड़ | टैक्स | accounting.manage |  |
| `gst_hsn` | HSN के हिसाब से बिक्री | टैक्स | accounting.manage |  |
| `sales_register` | बिक्री रजिस्टर | टैक्स | accounting.manage |  |
| `audit` | किसने क्या बदला | सुरक्षा | audit.view |  |
