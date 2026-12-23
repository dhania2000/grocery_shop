import type { Product } from './db'
import { qtyLabel } from './money'

/** Said when more is sold than the book has. It never stops the bill. */
export const shortText = (p: Product) =>
  `${p.nameHi}: लिखा हुआ माल ${p.stock > 0 ? `सिर्फ ${qtyLabel(p, p.stock)} बचा है` : 'खत्म है'}। बिल फिर भी बन जाएगा, और अगली बार माल चढ़ाते ही यह उसमें से अपने-आप घट जाएगा।${p.expiredQty > 0 ? ' तारीख निकला माल न बेचें।' : ''}`
