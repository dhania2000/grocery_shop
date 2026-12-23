'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { Mic, Search, Trash2 } from 'lucide-react'
import { db, type Product } from '@/lib/db'
import type { CartLine } from '@/lib/actions'
import { lineTotal, qtyForAmount, qtyLabel, rupees } from '@/lib/money'
import { getRecognizer, parseVoice, speak } from '@/lib/voice'
import { cn } from '@/lib/utils'
import { QuantitySheet } from '../pos/quantity-sheet'
import { CheckoutSheet } from '../pos/checkout-sheet'
import { BigButton, ScreenHeader, Sheet } from '../shared'

export function PosScreen() {
  const products = useLiveQuery(() => db.products.toArray(), [])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('सब')
  const [picked, setPicked] = useState<Product | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [cartOpen, setCartOpen] = useState(false)
  const [checkout, setCheckout] = useState(false)
  const [listening, setListening] = useState(false)

  const categories = useMemo(() => ['सब', ...new Set((products ?? []).map((p) => p.category))], [products])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (products ?? [])
      .filter((p) => category === 'सब' || p.category === category)
      .filter((p) => !q || [p.nameHi, p.nameEn.toLowerCase(), ...p.aliases].some((a) => a.includes(q)))
      .sort((a, b) => b.soldCount - a.soldCount)
  }, [products, query, category])

  const total = lines.reduce((s, l) => s + l.linePaise, 0)

  const addLine = (p: Product, qtyBase: number) => {
    const linePaise = lineTotal(p.pricePaise, qtyBase, p.mode)
    setLines((ls) => [
      ...ls,
      {
        key: crypto.randomUUID(),
        productId: p.id,
        name: p.nameHi,
        qtyBase,
        qtyLabel: qtyLabel(p, qtyBase),
        unitPricePaise: p.pricePaise,
        linePaise,
        lineCostPaise: p.costPaise > 0 ? lineTotal(p.costPaise, qtyBase, p.mode) : null,
      },
    ])
    setPicked(null)
    toast.success(`${p.nameHi} ${qtyLabel(p, qtyBase)} जुड़ा`, { duration: 1500 })
  }

  const listen = () => {
    const r = getRecognizer()
    if (!r) {
      toast.error('इस फ़ोन पर आवाज़ से बिल नहीं चलता। Chrome में खोलें।')
      return
    }
    setListening(true)
    r.onresult = (e) => {
      const text = e.results[0][0].transcript
      const intent = parseVoice(text, products ?? [])
      if (intent.kind === 'total') {
        speak(`कुल बिल ${Math.round(total / 100)} रुपये`)
        return
      }
      if (intent.kind === 'unknown') {
        toast.error(`समझ नहीं आया: "${text}"`)
        speak('समझ नहीं आया, फिर से बोलें')
        return
      }
      const p = intent.matches[0]
      if (intent.matches.length > 1 || (!intent.amountPaise && !intent.qtyBase)) {
        setQuery(p.nameHi)
        setPicked(intent.matches.length === 1 ? p : null)
        return
      }
      const qty = intent.amountPaise ? qtyForAmount(intent.amountPaise, p.pricePaise, p.mode) : intent.qtyBase!
      addLine(p, qty)
      speak(`${p.nameHi} ${qtyLabel(p, qty)} जोड़ा`)
    }
    r.onerror = () => toast.error('आवाज़ सुनाई नहीं दी')
    r.onend = () => setListening(false)
    r.start()
  }

  return (
    <div className="flex flex-col">
      <ScreenHeader
        title="सामान बेचें"
        back={{ name: 'home' }}
        action={
          <button
            type="button"
            onClick={listen}
            aria-label="बोलकर सामान जोड़ें"
            className={cn(
              'flex size-14 items-center justify-center rounded-full bg-accent text-accent-foreground shadow',
              listening && 'animate-pulse ring-4 ring-accent/40',
            )}
          >
            <Mic className="size-7" aria-hidden="true" />
          </button>
        }
      />

      <div className="flex flex-col gap-3 px-4 pt-3">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="सामान खोजें: आटा, चीनी…"
            aria-label="सामान खोजें"
            className="min-h-14 w-full rounded-2xl border-2 bg-card pl-12 pr-4 text-lg outline-none focus:border-primary"
          />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={cn(
                'min-h-11 shrink-0 rounded-full border-2 px-4 font-semibold',
                category === c ? 'border-primary bg-primary text-primary-foreground' : 'bg-card',
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <ul className="grid grid-cols-2 gap-3 pb-28 sm:grid-cols-3 lg:grid-cols-4">
          {visible.map((p) => {
            const low = p.stock <= p.minStock
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setPicked(p)}
                  className="flex w-full flex-col overflow-hidden rounded-3xl bg-card text-left shadow-sm active:scale-[0.98]"
                >
                  <div className="relative aspect-square w-full bg-muted">
                    {p.image && (
                      <Image src={p.image} alt="" fill sizes="(max-width: 640px) 50vw, 25vw" className="object-cover" />
                    )}
                    {low && (
                      <span className="absolute left-2 top-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-destructive-foreground">
                        कम स्टॉक
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col p-3">
                    <span className="font-heading text-xl font-bold leading-tight">{p.nameHi}</span>
                    <span className="text-base text-muted-foreground tabular">
                      {rupees(p.pricePaise)}/{p.mode === 'weight' ? 'किलो' : p.mode === 'volume' ? 'लीटर' : 'पीस'}
                    </span>
                  </div>
                </button>
              </li>
            )
          })}
          {products && visible.length === 0 && (
            <li className="col-span-full py-10 text-center text-lg text-muted-foreground">कोई सामान नहीं मिला</li>
          )}
        </ul>
      </div>

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-20 px-3 pb-3 md:bottom-0 md:left-56">
          <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-3xl bg-foreground p-2 text-background shadow-xl">
            <button type="button" onClick={() => setCartOpen(true)} className="flex-1 px-3 py-1 text-left">
              <span className="block text-sm opacity-80">{lines.length} सामान · बिल देखें</span>
              <span className="font-heading text-3xl font-extrabold tabular">{rupees(total)}</span>
            </button>
            <BigButton variant="accent" onClick={() => setCheckout(true)}>
              पैसे लें
            </BigButton>
          </div>
        </div>
      )}

      <QuantitySheet product={picked} onClose={() => setPicked(null)} onAdd={addLine} />

      <Sheet open={cartOpen} onClose={() => setCartOpen(false)} title="आपका बिल">
        <ul className="flex flex-col divide-y">
          {lines.map((l) => (
            <li key={l.key} className="flex items-center gap-3 py-3">
              <div className="flex-1">
                <p className="text-lg font-semibold">{l.name}</p>
                <p className="text-muted-foreground">{l.qtyLabel}</p>
              </div>
              <p className="font-heading text-xl font-bold tabular">{rupees(l.linePaise)}</p>
              <button
                type="button"
                aria-label={`${l.name} हटाएँ`}
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive"
              >
                <Trash2 className="size-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex items-center justify-between border-t pt-4">
          <span className="text-lg">कुल</span>
          <span className="font-heading text-3xl font-extrabold tabular">{rupees(total)}</span>
        </div>
        <BigButton
          className="mt-4 w-full"
          onClick={() => {
            setCartOpen(false)
            setCheckout(true)
          }}
          disabled={lines.length === 0}
        >
          पैसे लें
        </BigButton>
      </Sheet>

      <CheckoutSheet
        open={checkout}
        lines={lines}
        onClose={() => setCheckout(false)}
        onDone={() => {
          setCheckout(false)
          setLines([])
        }}
      />
    </div>
  )
}
