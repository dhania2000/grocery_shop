'use client'

import {
  BookOpen,
  Calculator,
  HandCoins,
  Landmark,
  Monitor,
  Truck,
  Users,
  Wallet,
  NotebookPen,
  PackagePlus,
  Receipt,
  ShoppingBasket,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import { useNav, type Route } from '../nav'
import { useTodaySummary } from '@/lib/use-today'
import { canRoute } from '@/lib/permissions'
import { useMe } from '../me'
import { rupees } from '@/lib/money'
import { speak } from '@/lib/voice'
import { cn } from '@/lib/utils'

type Tile = { label: string; icon: LucideIcon; to: Route; tone: 'primary' | 'danger' | 'accent' | 'plain' }

const TILES: Tile[] = [
  { label: 'सामान बेचें', icon: ShoppingBasket, to: { name: 'pos' }, tone: 'primary' },
  { label: 'उधार लिखें', icon: NotebookPen, to: { name: 'khata', intent: 'credit' }, tone: 'danger' },
  { label: 'पैसे वापस लें', icon: HandCoins, to: { name: 'khata', intent: 'payment' }, tone: 'accent' },
  { label: 'ग्राहक खाते', icon: BookOpen, to: { name: 'khata' }, tone: 'plain' },
  { label: 'पैसे निकालें', icon: Landmark, to: { name: 'banking' }, tone: 'plain' },
  { label: 'ऑनलाइन काम', icon: Monitor, to: { name: 'services' }, tone: 'plain' },
  { label: 'दुकान का माल', icon: Warehouse, to: { name: 'stock' }, tone: 'plain' },
  { label: 'माल खरीदें', icon: Truck, to: { name: 'purchase' }, tone: 'plain' },
  { label: 'सप्लायर खाते', icon: Users, to: { name: 'suppliers' }, tone: 'plain' },
  { label: 'नया सामान जोड़ें', icon: PackagePlus, to: { name: 'add-product' }, tone: 'plain' },
  { label: 'खर्च लिखें', icon: Receipt, to: { name: 'expense' }, tone: 'plain' },
  { label: 'गल्ले का हिसाब', icon: Wallet, to: { name: 'galla' }, tone: 'plain' },
  { label: 'आज का हिसाब', icon: Calculator, to: { name: 'today' }, tone: 'plain' },
]

export function HomeScreen() {
  const { go } = useNav()
  const { me, can } = useMe()
  const s = useTodaySummary()
  const tiles = me ? TILES.filter((t) => canRoute(me, t.to)) : []
  const seesMoney = can('report.profit')

  const tellSummary = () => {
    if (!s) return
    speak(
      `आज ${s.bills} बिल बने। बिक्री ${Math.round(s.salesPaise / 100)} रुपये। कमाई लगभग ${Math.round(
        s.netProfitPaise / 100,
      )} रुपये। ग्राहकों से कुल ${Math.round(s.outstandingPaise / 100)} रुपये लेना बाकी है।`,
    )
  }

  return (
    <div className="flex flex-col gap-5 px-4 pt-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base text-muted-foreground">
            {new Date().toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="font-heading text-3xl font-extrabold text-primary">अपनी दुकान</h1>
        </div>
        {seesMoney && (
          <button
            type="button"
            onClick={tellSummary}
            className="min-h-12 rounded-full border-2 border-primary px-4 font-semibold text-primary"
          >
            हिसाब सुनें
          </button>
        )}
      </header>

      {!seesMoney && (
        <section aria-label="स्वागत" className="rounded-3xl bg-primary p-5 text-primary-foreground">
          <p className="text-base opacity-90">नमस्ते</p>
          <p className="font-heading text-3xl font-extrabold">{me?.name}</p>
          <p className="text-base opacity-90">{me?.roleHi}</p>
        </section>
      )}

      {seesMoney && (
      <section aria-label="आज का सार" className="rounded-3xl bg-primary p-5 text-primary-foreground">
        <p className="text-base opacity-90">आज की बिक्री</p>
        <p className="font-heading text-5xl font-extrabold tabular">{rupees(s?.salesPaise ?? 0)}</p>
        <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-primary-foreground/25 pt-4">
          <div>
            <dt className="text-sm opacity-85">कमाई</dt>
            <dd className="font-heading text-xl font-bold tabular">{rupees(s?.netProfitPaise ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-sm opacity-85">लेना बाकी</dt>
            <dd className="font-heading text-xl font-bold tabular">{rupees(s?.outstandingPaise ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-sm opacity-85">गल्ले में आया</dt>
            <dd className="font-heading text-xl font-bold tabular">{rupees(s?.cashNetPaise ?? 0)}</dd>
          </div>
        </dl>
      </section>
      )}

      {s && (s.lowStock > 0 || s.pendingServices > 0 || !s.session || s.pendingBank > 0 || s.pendingSettlePaise > 0) && (
        <div className="flex flex-wrap gap-2">
          {!s.session && can('cash.open_close') && (
            <button
              type="button"
              onClick={() => go({ name: 'galla' })}
              className="min-h-12 rounded-full bg-primary/10 px-4 font-semibold text-primary"
            >
              आज का गल्ला खोलें
            </button>
          )}
          {s.pendingBank > 0 && can('banking.manage') && (
            <button
              type="button"
              onClick={() => go({ name: 'banking' })}
              className="min-h-12 rounded-full bg-accent/30 px-4 font-semibold text-accent-foreground"
            >
              {s.pendingBank} बैंक लेन-देन रुके
            </button>
          )}
          {s.pendingSettlePaise > 0 && can('settlement.manage') && (
            <button
              type="button"
              onClick={() => go({ name: 'banking' })}
              className="min-h-12 rounded-full bg-accent/30 px-4 font-semibold text-accent-foreground"
            >
              {rupees(s.pendingSettlePaise)} पोर्टल से आना बाकी
            </button>
          )}
          {s.lowStock > 0 && me && canRoute(me, { name: 'stock' }) && (
            <button
              type="button"
              onClick={() => go({ name: 'stock' })}
              className="min-h-12 rounded-full bg-destructive/10 px-4 font-semibold text-destructive"
            >
              {s.lowStock} सामान कम है
            </button>
          )}
          {s.pendingServices > 0 && can('service.manage') && (
            <button
              type="button"
              onClick={() => go({ name: 'services' })}
              className="min-h-12 rounded-full bg-accent/30 px-4 font-semibold text-accent-foreground"
            >
              {s.pendingServices} काम बाकी
            </button>
          )}
        </div>
      )}

      <nav aria-label="काम चुनें" className="grid grid-cols-3 gap-3 md:grid-cols-4">
        {tiles.map((t, i) => {
          const Icon = t.icon
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => go(t.to)}
              style={{ animationDelay: `${i * 35}ms` }}
              className={cn(
                'flex min-h-28 flex-col items-center justify-center gap-2 rounded-3xl p-3 text-center shadow-sm animate-in fade-in slide-in-from-bottom-2 fill-mode-both active:scale-[0.97]',
                i === 0 && 'col-span-3 min-h-24 flex-row gap-4 md:col-span-4',
                t.tone === 'primary' && 'bg-accent text-accent-foreground',
                t.tone === 'danger' && 'bg-destructive text-destructive-foreground',
                t.tone === 'accent' && 'bg-secondary text-secondary-foreground',
                t.tone === 'plain' && 'bg-card text-foreground',
              )}
            >
              <Icon className={cn(i === 0 ? 'size-10' : 'size-9')} aria-hidden="true" />
              <span className={cn('font-heading font-bold leading-tight', i === 0 ? 'text-3xl' : 'text-lg')}>
                {t.label}
              </span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
