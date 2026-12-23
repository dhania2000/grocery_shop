'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Home, LayoutGrid, Lock, Mic, Monitor } from 'lucide-react'
import { canRoute, type Me } from '@/lib/permissions'
import { loadPrefs } from '@/lib/prefs'
import { startSync } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { Assistant } from './assistant'
import { PinLock } from './lock'
import { MeContext } from './me'
import { NavContext, type Route } from './nav'
import { AccountsScreen } from './screens/accounts'
import { BankingScreen } from './screens/banking'
import { CustomerScreen } from './screens/customer'
import { ExpenseScreen } from './screens/expense'
import { GallaScreen } from './screens/galla'
import { HomeScreen, MoreScreen, SyncBadge } from './screens/home'
import { NoticesScreen, SyncScreen } from './screens/inbox'
import { KhataScreen } from './screens/khata'
import { LibraryScreen } from './screens/library'
import { PosScreen } from './screens/pos'
import { ProductScreen } from './screens/product'
import { PurchaseScreen } from './screens/purchase'
import { ReportsScreen } from './screens/reports'
import { SalesScreen } from './screens/sales'
import { SearchScreen } from './screens/search'
import { JobScreen, ServicesScreen } from './screens/services'
import { SettingsScreen } from './screens/settings'
import { StaffScreen } from './screens/staff'
import { StockScreen } from './screens/stock'
import { SuppliersScreen } from './screens/suppliers'
import { TodayScreen } from './screens/today'
import { ScreenHeader } from './shared'
import { keepForOffline } from './sw-register'

const TABS: { name: 'home' | 'khata' | 'services' | 'more'; label: string; icon: typeof Home; also: Route['name'][] }[] = [
  { name: 'home', label: 'होम', icon: Home, also: ['pos', 'sales', 'search', 'notices', 'sync'] },
  { name: 'khata', label: 'खाते', icon: BookOpen, also: ['customer'] },
  { name: 'services', label: 'ऑनलाइन काम', icon: Monitor, also: ['job'] },
  { name: 'more', label: 'सारे काम', icon: LayoutGrid, also: ['stock', 'product', 'library', 'expense', 'today', 'banking', 'suppliers', 'purchase', 'galla', 'staff', 'accounts', 'reports', 'settings'] },
]
/** Tabs before the mic in the phone's bar. A computer has the mic above the list instead. */
const BEFORE_MIC = 2

/** Next.js keeps its own notes in the history state and reloads the whole page on "back" when they are missing, so they are always carried along. */
const entry = (r: Route) => ({ ...history.state, r })

/** Where the shortcuts of the app's icon lead (see app/manifest.ts). */
const SHORTCUTS: Record<string, Route> = { bill: { name: 'pos' }, credit: { name: 'khata', intent: 'credit' }, payment: { name: 'khata', intent: 'payment' }, today: { name: 'today' } }

function Screen({ r }: { r: Route }) {
  switch (r.name) {
    case 'home': return <HomeScreen />
    case 'pos': return <PosScreen say={r.say} />
    case 'sales': return <SalesScreen id={r.id} />
    case 'khata': return <KhataScreen intent={r.intent} />
    case 'customer': return <CustomerScreen id={r.id} intent={r.intent} />
    case 'services': return <ServicesScreen write={r.write} />
    case 'job': return <JobScreen id={r.id} />
    case 'more': return <MoreScreen />
    case 'stock': return <StockScreen />
    case 'product': return <ProductScreen id={r.id} />
    case 'library': return <LibraryScreen {...r} />
    case 'expense': return <ExpenseScreen />
    case 'today': return <TodayScreen />
    case 'banking': return <BankingScreen withdraw={r.withdraw} />
    case 'suppliers': return <SuppliersScreen id={r.id} />
    case 'purchase': return <PurchaseScreen />
    case 'galla': return <GallaScreen />
    case 'staff': return <StaffScreen />
    case 'accounts': return <AccountsScreen />
    case 'reports': return <ReportsScreen open={r.key} uuid={r.uuid} />
    case 'settings': return <SettingsScreen />
    case 'notices': return <NoticesScreen />
    case 'search': return <SearchScreen />
    case 'sync': return <SyncScreen />
  }
}

export function AppShell({ me }: { me: Me }) {
  const [at, setAt] = useState<{ r: Route; n: number }>({ r: { name: 'home' }, n: 0 })
  const [talk, setTalk] = useState(false)
  const now = useRef<Route>({ name: 'home' })
  const show = useCallback((r: Route) => { now.current = canRoute(me, r) ? r : { name: 'home' }; setAt((x) => ({ r: now.current, n: x.n + 1 })); window.scrollTo({ top: 0 }) }, [me])
  const go = useCallback((r: Route) => { show(r); history.pushState(entry(now.current), '') }, [show])

  useEffect(() => { loadPrefs(); return startSync(me.id) }, [me.id])
  useEffect(() => { const t = setTimeout(() => void keepForOffline().catch(() => {}), 1000); return () => clearTimeout(t) }, [])
  // The phone's back button closes an open sheet first, then goes back one screen.
  useEffect(() => {
    const to = SHORTCUTS[new URLSearchParams(location.search).get('go') ?? '']
    history.replaceState(entry({ name: 'home' }), '', '/')
    if (to) go(to)
    const back = (e: PopStateEvent) => {
      if (document.documentElement.dataset.keys) { window.dispatchEvent(new Event('ad-keys-close')); return history.pushState(entry(now.current), '') }
      if (document.querySelector('[role=dialog]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        return history.pushState(entry(now.current), '')
      }
      show((e.state?.r as Route) ?? { name: 'home' })
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [show, go])

  const tabs = TABS.filter((t) => canRoute(me, { name: t.name }))
  return (
    <MeContext.Provider value={me}>
      <NavContext.Provider value={{ route: at.r, go }}>
        <PinLock>
          <div className="mx-auto flex min-h-dvh max-w-3xl flex-col md:max-w-6xl md:flex-row">
            <nav aria-label="मुख्य मेनू" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-r md:border-t-0">
              <div className="hidden flex-col gap-3 px-5 py-6 md:flex">
                <div><p className="font-heading text-2xl font-bold text-primary">अपनी दुकान</p><p className="text-sm text-muted-foreground">{me.name} · {me.roleHi}</p></div>
                <SyncBadge />
                <button type="button" onClick={() => setTalk(true)} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary font-semibold text-primary-foreground"><Mic className="size-5" aria-hidden="true" />बोलकर काम करें</button>
              </div>
              <ul className="grid md:flex md:flex-col md:gap-1 md:px-3" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
                {tabs.map((t, i) => {
                  const active = t.name === at.r.name || t.also.includes(at.r.name)
                  const Icon = t.icon
                  return <Fragment key={t.name}>{i === Math.min(BEFORE_MIC, tabs.length - 1) && <li className="md:hidden"><button type="button" onClick={() => setTalk(true)} aria-label="बोलकर काम करें" className="flex min-h-16 w-full flex-col items-center justify-end gap-1 pb-2 text-xs font-semibold text-primary"><span className="-mt-6 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-card"><Mic className="size-7" aria-hidden="true" /></span><span className="leading-tight">बोलें</span></button></li>}<li><button type="button" onClick={() => go({ name: t.name } as Route)} aria-current={active ? 'page' : undefined} className={cn('flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-semibold md:min-h-12 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-4 md:text-base', active ? 'text-primary md:bg-secondary' : 'text-muted-foreground')}><Icon className="size-6" aria-hidden="true" /><span className="text-center leading-tight">{t.label}</span></button></li></Fragment>
                })}
              </ul>
            </nav>
            <main className="min-w-0 flex-1 pb-[calc(8rem+var(--keys,0px))] md:pb-[calc(2.5rem+var(--keys,0px))]">{canRoute(me, at.r) ? <Screen key={at.n} r={at.r} /> : <NotAllowed />}</main>
            <Assistant open={talk} onClose={() => setTalk(false)} />
          </div>
        </PinLock>
      </NavContext.Provider>
    </MeContext.Provider>
  )
}
function NotAllowed() {
  return <div><ScreenHeader title="अनुमति नहीं" back={{ name: 'home' }} /><div className="flex flex-col items-center gap-3 px-4 pt-10 text-center"><Lock className="size-12 text-muted-foreground" aria-hidden="true" /><p className="text-lg">यह काम आपके खाते में चालू नहीं है। दुकान मालिक से पूछें।</p></div></div>
}
