'use client'

import { useState } from 'react'
import { AlertTriangle, BarChart3, Bell, BookOpen, Calculator, CloudOff, HandCoins, History, Landmark, LibraryBig, Monitor, NotebookPen, PackagePlus, PiggyBank, RefreshCw, Receipt, Settings, ShoppingBasket, Truck, UserCog, Users, Wallet, Warehouse, type LucideIcon } from 'lucide-react'
import { istDate } from '@/lib/core'
import { rupees } from '@/lib/money'
import { canRoute } from '@/lib/permissions'
import { usePrefs } from '@/lib/prefs'
import { sync, useShop, useSync } from '@/lib/sync'
import { useTodaySummary } from '@/lib/use-today'
import { cn } from '@/lib/utils'
import { SearchBox } from '../kit'
import { InstallCard } from '../install'
import { MyPhoto } from '../my-photo'
import { useMe } from '../me'
import { useNav, type Route } from '../nav'
import { ScreenHeader } from '../shared'
import { Results } from './search'

type Tile = { label: string; hint: string; icon: LucideIcon; img?: string; to: Route; tone?: string; more?: boolean }
export const TILES: Tile[] = [
  { label: 'सामान बेचें', img: 'sell', hint: 'बिल बनाएँ', icon: ShoppingBasket, to: { name: 'pos' }, tone: 'bg-accent text-accent-foreground' },
  { label: 'कैलकुलेटर', hint: 'सामान चुनें, कुल अपने-आप', icon: Calculator, to: { name: 'pos', calc: true } },
  { label: 'उधार लिखें', img: 'khata', hint: 'किसने उधार लिया', icon: NotebookPen, to: { name: 'khata', intent: 'credit' }, tone: 'bg-destructive text-destructive-foreground' },
  { label: 'पैसे वापस लें', img: 'payment', hint: 'उधार का पैसा मिला', icon: HandCoins, to: { name: 'khata', intent: 'payment' }, tone: 'bg-secondary text-secondary-foreground' },
  { label: 'ग्राहक खाते', img: 'customers', hint: 'किससे कितना लेना है', icon: BookOpen, to: { name: 'khata' } },
  { label: 'पैसे निकालें', img: 'banking', hint: 'AEPS, जमा, रिचार्ज का हिसाब', icon: Landmark, to: { name: 'banking' } },
  { label: 'ऑनलाइन काम', img: 'services', hint: 'ई-मित्र और CSC', icon: Monitor, to: { name: 'services' } },
  { label: 'दुकान का माल', img: 'stock', hint: 'क्या कितना बचा है', icon: Warehouse, to: { name: 'stock' } },
  { label: 'माल खरीदें', img: 'purchase', hint: 'आया हुआ माल चढ़ाएँ', icon: Truck, to: { name: 'purchase' } },
  { label: 'सामान की लाइब्रेरी', hint: 'फोटो देखकर चुनें और जोड़ें', icon: LibraryBig, to: { name: 'library' } },
  { label: 'नया सामान जोड़ें', hint: 'फोटो, नाम, भाव, स्टॉक', icon: PackagePlus, to: { name: 'library', add: 'product' } },
  { label: 'खर्च लिखें', img: 'expense', hint: 'बिजली, किराया, घर का खर्च', icon: Receipt, to: { name: 'expense' } },
  { label: 'गल्ले का हिसाब', img: 'cash', hint: 'खोलें, रकम बदलें, शाम को बंद करें', icon: Wallet, to: { name: 'galla' } },
  { label: 'आज का हिसाब', img: 'today', hint: 'बिक्री और असली कमाई', icon: Calculator, to: { name: 'today' } },
  { label: 'सप्लायर खाते', hint: 'किसको कितना देना है', icon: Users, to: { name: 'suppliers' }, more: true },
  { label: 'पुराने बिल', hint: 'बिल देखें, माल वापस लें', icon: History, to: { name: 'sales' }, more: true },
  { label: 'रिपोर्ट', hint: 'सारे हिसाब, छापें या डाउनलोड करें', icon: BarChart3, to: { name: 'reports' }, more: true },
  { label: 'बैंक और वॉलेट', hint: 'खाते, पैसे इधर-उधर', icon: PiggyBank, to: { name: 'accounts' }, more: true },
  { label: 'कर्मचारी', hint: 'किसको क्या काम करने दें', icon: UserCog, to: { name: 'staff' }, more: true },
  { label: 'सेटिंग', img: 'more', hint: 'दुकान, रसीद, PIN, बैकअप', icon: Settings, to: { name: 'settings' }, more: true },
]

const istHour = () => new Date(Date.now() + 330 * 60000).getUTCHours()
export function HomeScreen() {
  const { go } = useNav()
  const { me, can } = useMe()
  const shop = useShop()
  const s = useTodaySummary()
  const { advanced } = usePrefs()
  const [q, setQ] = useState('')
  if (!me) return null
  const seesMoney = can('report.view')
  const chip = (show: unknown, label: string, to: Route, bad?: boolean) => (show && canRoute(me, to) ? <button key={label} type="button" onClick={() => go(to)} className={cn('min-h-12 rounded-full px-4 font-semibold', bad ? 'bg-destructive/10 text-destructive' : 'bg-accent/30 text-accent-foreground')}>{label}</button> : null)
  const chips = s && [
    chip(can('cash.open_close') && s.openDay && s.openDay < istDate(Date.now()), 'पिछला गल्ला बंद करें', { name: 'galla' }, true), chip(can('cash.open_close') && s.sessionOpen && istHour() >= 18, 'आज का गल्ला बंद करें', { name: 'galla' }),
    chip(!s.session && !s.openDay && can('cash.open_close'), 'आज का गल्ला खोलें', { name: 'galla' }), chip(s.reviews, `${s.reviews} गल्ले का फर्क देखें`, { name: 'galla' }, true), chip(s.lowStock, `${s.lowStock} सामान कम है`, { name: 'stock' }, true), chip(s.expired, `${s.expired} सामान की तारीख निकली`, { name: 'stock' }, true),
    chip(s.stuckBank, `${s.stuckBank} बैंक लेन-देन रुके`, { name: 'banking' }), chip(s.settlePaise && can('settlement.manage'), `${rupees(s.settlePaise)} कंपनी से आना बाकी`, { name: 'banking' }), chip(s.pendingJobs, `${s.pendingJobs} काम चालू`, { name: 'services' }), chip(can('audit.view') && shop?.deniedToday, `${shop?.deniedToday} बार बिना अनुमति कोशिश`, { name: 'reports', key: 'audit' }, true),
  ].filter(Boolean)
  const tiles = TILES.filter((t) => (advanced || !t.more) && canRoute(me, t.to))
  return (
    <div className="flex flex-col gap-4 px-4 pt-4">
      <header className="flex items-center justify-between gap-2">
        <MyPhoto />
        <div className="min-w-0 flex-1">
          <h1 className={cn('line-clamp-2 break-words font-heading font-extrabold text-primary', (shop?.shop.nameHi ?? '').length > 16 ? 'text-lg' : 'text-2xl', 'leading-snug')}>{shop?.shop.nameHi || 'अपनी दुकान'}</h1>
          <p suppressHydrationWarning className="text-sm text-muted-foreground">{new Date().toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="flex gap-2"><SyncBadge /><button type="button" onClick={() => go({ name: 'notices' })} aria-label={`सूचनाएँ${s?.unread ? `, ${s.unread} नई` : ''}`} className="relative flex size-12 items-center justify-center rounded-full bg-card shadow-sm"><Bell className="size-6" aria-hidden="true" />{!!s?.unread && <span className="absolute -right-1 -top-1 min-w-6 rounded-full bg-destructive px-1 text-center text-sm font-bold text-destructive-foreground">{s.unread}</span>}</button></div>
      </header>
      <SearchBox value={q} onChange={setQ} placeholder="ग्राहक या सामान खोजें" />
      {q.trim() ? <Results q={q.trim()} /> : (
        <>
          {shop && shop.settings.setup_done !== '1' && can('settings.manage') && <button type="button" onClick={() => go({ name: 'settings' })} className="rounded-3xl border-2 border-dashed border-primary p-4 text-left"><span className="block font-heading text-xl font-bold text-primary">पहले दुकान की जानकारी भरें</span><span className="text-lg">नाम, पता और UPI। रसीद पर यही छपेगा।</span></button>}
          {seesMoney ? (
            <button type="button" onClick={() => go({ name: 'today' })} className="rounded-3xl bg-primary p-5 text-left text-primary-foreground">
              <span className="block text-base opacity-90">आज की बिक्री</span>
              <span className="block font-heading text-5xl font-extrabold tabular">{rupees(s?.salesPaise ?? 0)}</span>
              <span className="mt-3 grid grid-cols-3 gap-3 border-t border-primary-foreground/25 pt-3">
                {([['असली कमाई', can('report.profit') && s?.profit ? s.profit.netPaise : null], ['लेना बाकी', s?.outstandingPaise ?? 0], ['गल्ले में', s?.cashNowPaise ?? null]] as const).map(([l, v]) => <span key={l}><span className="block text-sm opacity-85">{l}</span><span className="block font-heading text-xl font-bold tabular">{v === null ? '—' : rupees(v)}</span></span>)}
              </span>
            </button>
          ) : <section className="rounded-3xl bg-primary p-5 text-primary-foreground"><p className="opacity-90">नमस्ते</p><p className="font-heading text-3xl font-extrabold">{me.name}</p><p className="opacity-90">{me.roleHi}</p></section>}
          <InstallCard />
          {!!chips?.length && <div className="flex flex-wrap gap-2">{chips}</div>}
          <nav aria-label="काम चुनें" className="grid grid-cols-3 gap-3 md:grid-cols-4 lg:grid-cols-6">
            {tiles.map((t, i) => (
              <button key={t.label} type="button" onClick={() => go(t.to)} aria-label={`${t.label}, ${t.hint}`} className={cn('group flex flex-col items-center justify-center gap-1 rounded-3xl border border-border bg-card p-2 pb-3 text-center shadow-[0_1px_2px_oklch(0.21_0.04_275/0.06)] transition-transform active:scale-[0.97]', i === 0 && 'col-span-3 flex-row justify-start gap-4 border-primary bg-primary p-3 text-primary-foreground md:col-span-4 lg:col-span-6')}>
                <TileArt tile={t} big={i === 0} />
                <span className={cn('flex flex-col', i === 0 && 'items-start text-left')}>
                  <span className={cn('font-heading font-bold leading-tight text-balance', i === 0 ? 'text-3xl' : 'text-base')}>{t.label}</span>
                  {i === 0 && <span className="text-lg opacity-85">{t.hint}</span>}
                </span>
              </button>
            ))}
          </nav>
        </>
      )}
    </div>
  )
}
/** Picture first: the illustration is what a non-reader recognises; the icon is the fallback. */
function TileArt({ tile, big, small }: { tile: Tile; big?: boolean; small?: boolean }) {
  const Icon = tile.icon
  const size = big ? 'size-24' : small ? 'size-14' : 'size-20'
  if (!tile.img) return <span className={cn('flex shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground', size)}><Icon className={small ? 'size-7' : 'size-9'} aria-hidden="true" /></span>
  return <img src={`/illus/${tile.img}.webp`} alt="" aria-hidden="true" width={160} height={160} loading={big ? 'eager' : 'lazy'} className={cn('shrink-0 rounded-2xl object-cover', size)} />
}

export function SyncBadge() {
  const { go } = useNav()
  const s = useSync()
  const n = s.pending + s.failed
  const text = s.failed ? `${s.failed} काम सेव नहीं हुए` : s.state === 'login' ? 'दोबारा लॉगिन करें' : s.state === 'offline' ? `इंटरनेट नहीं${n ? `, ${n} भेजना बाकी` : ''}` : n ? `${n} भेजना बाकी` : ''
  const Icon = s.failed || s.state === 'login' ? AlertTriangle : s.state === 'offline' ? CloudOff : RefreshCw
  if (!text) return null
  return <button type="button" onClick={() => go({ name: 'sync' })} aria-label={text} className={cn('flex min-h-12 items-center gap-2 rounded-full px-3 font-semibold', s.failed || s.state === 'login' ? 'bg-destructive text-destructive-foreground' : 'bg-accent/40')}><Icon className={cn('size-5', s.state === 'busy' && 'animate-spin')} aria-hidden="true" />{n > 0 && n}</button>
}

export function MoreScreen() {
  const { go } = useNav()
  const { me } = useMe()
  return (
    <div>
      <ScreenHeader title="सारे काम" />
      <div className="grid gap-3 px-4 pt-4 md:grid-cols-2">
        {me && TILES.filter((t) => canRoute(me, t.to)).map((t) => (
          <button key={t.label} type="button" onClick={() => go(t.to)} className="flex min-h-20 items-center gap-4 rounded-3xl border border-border bg-card p-3 text-left"><TileArt tile={t} small /><span><span className="block font-heading text-xl font-bold">{t.label}</span><span className="text-muted-foreground">{t.hint}</span></span></button>))}
        <button type="button" onClick={() => void sync()} className="min-h-14 rounded-2xl border-2 text-lg font-semibold">अभी सारा हिसाब ताज़ा करें</button>
      </div>
    </div>
  )
}
