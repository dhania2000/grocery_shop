'use client'

import { useState } from 'react'
import { fillProducts } from '@/lib/actions'
import type { Product } from '@/lib/db'
import { priceUnit, toPaise } from '@/lib/money'
import { Rs, useRun } from '../kit'
import { useMe } from '../me'
import { BigButton, Sheet } from '../shared'

/** The first time an item is sold its price is written down, and the sale goes on. */
export function AskPrice({ p, onClose, onDone }: { p: Product; onClose: () => void; onDone: (p: Product) => void }) {
  const { can } = useMe()
  const [price, setPrice] = useState('')
  const [busy, run] = useRun()
  const paise = toPaise(price)
  return (
    <Sheet open onClose={onClose} title={p.nameHi}>
      {can('product.manage') ? (
        <div className="flex flex-col gap-4">
          <Rs label={`बेचने का भाव (1 ${priceUnit(p)})`} value={price} onChange={setPrice} />
          <BigButton disabled={busy || paise <= 0} onClick={async () => { if (await run(() => fillProducts([{ uuid: p.uuid, pricePaise: paise, stock: 0 }]))) onDone({ ...p, pricePaise: paise }) }}>भाव सेव करके बेचें</BigButton>
        </div>
      ) : <p className="text-lg">इसका भाव अभी नहीं लिखा है। मालिक से भाव लिखवाएँ।</p>}
    </Sheet>
  )
}
