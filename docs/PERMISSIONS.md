# Permissions

Product library: looking needs any stock, purchase or item right; adding, editing, placing, hiding and sending to the shared list need `product.manage`; repacking needs `stock.adjust`; deciding on the shared list needs `settings.manage` in the first shop; family reports need `report.profit`.

The server checks these on every request. ⚠ marks a sensitive right. The owner can change roles or make new ones in the app (कर्मचारी → किस काम वाले को क्या करने दें); this is the starting set.

| Permission | काम | मालिक | सेल्समैन | कैशियर | CSC ऑपरेटर | मुनीम | मैनेजर | ई-मित्र कर्मचारी | माल संभालने वाला |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `sale.create` | सामान बेचें | ✓ | ✓ | ✓ |  |  | ✓ |  |  |
| `sale.discount` | छूट देना | ✓ | ✓ | ✓ |  |  | ✓ |  |  |
| `sale.price_override` ⚠ | भाव बदलना | ✓ |  |  |  |  | ✓ |  |  |
| `sale.return` ⚠ | माल वापसी | ✓ |  |  |  |  | ✓ |  |  |
| `sale.void` ⚠ | बिल रद्द करना | ✓ |  |  |  |  | ✓ |  |  |
| `credit.create` | उधार देना | ✓ | ✓ | ✓ |  |  | ✓ |  |  |
| `credit.collect` | पैसे वापस लेना | ✓ |  | ✓ |  | ✓ | ✓ |  |  |
| `credit.write_off` ⚠ | उधार माफ़ करना | ✓ |  |  |  |  | ✓ |  |  |
| `customer.manage` | ग्राहक संभालना | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `product.manage` | सामान जोड़ना/बदलना | ✓ |  |  |  |  | ✓ |  | ✓ |
| `product.view_cost` ⚠ | खरीद भाव देखना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `stock.adjust` ⚠ | स्टॉक ठीक करना | ✓ |  |  |  |  | ✓ |  | ✓ |
| `purchase.manage` | माल खरीदना | ✓ |  |  |  | ✓ | ✓ |  | ✓ |
| `supplier.pay` ⚠ | सप्लायर को पैसे देना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `service.manage` | ऑनलाइन काम | ✓ |  |  | ✓ |  | ✓ | ✓ |  |
| `banking.manage` | पैसे निकालना (AEPS) | ✓ |  |  | ✓ |  | ✓ | ✓ |  |
| `settlement.manage` ⚠ | पैसे आने का हिसाब | ✓ |  |  |  | ✓ | ✓ |  |  |
| `cash.open_close` | गल्ला खोलना/बंद करना | ✓ |  | ✓ | ✓ |  | ✓ | ✓ |  |
| `expense.create` | खर्च लिखना | ✓ |  | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `report.view` ⚠ | रिपोर्ट देखना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `report.profit` ⚠ | कमाई देखना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `settings.manage` ⚠ | सेटिंग बदलना | ✓ |  |  |  |  |  |  |  |
| `user.manage` ⚠ | कर्मचारी संभालना | ✓ |  |  |  |  |  |  |  |
| `audit.view` ⚠ | बदलाव का रिकॉर्ड देखना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `data.export` ⚠ | डेटा निकालना | ✓ |  |  |  | ✓ |  |  |  |
| `document.view` ⚠ | ग्राहक के दस्तावेज देखना | ✓ |  |  | ✓ |  | ✓ | ✓ |  |
| `backup.manage` ⚠ | बैकअप लेना | ✓ |  |  |  |  |  |  |  |
| `accounting.manage` ⚠ | बहीखाता और महीना बंद करना | ✓ |  |  |  | ✓ |  |  |  |
| `cash.approve` ⚠ | गल्ले का फर्क मंज़ूर करना | ✓ |  |  |  |  | ✓ |  |  |
| `service.view_all` | सबके ऑनलाइन काम देखना | ✓ |  |  |  | ✓ | ✓ |  |  |
| `account.manage` ⚠ | बैंक और वॉलेट | ✓ |  |  |  | ✓ | ✓ |  |  |
