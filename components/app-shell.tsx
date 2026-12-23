'use client'

import { useCallback, useState } from 'react'
import { BookOpen, Home, LayoutGrid, Lock, Monitor, ShoppingBasket } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canRoute, type Me } from '@/lib/permissions'
import { NavContext, type Route } from './nav'
import { MeContext } from './me'
import { HomeScreen } from './screens/home'
import { PosScreen } from './screens/pos'
import { KhataScreen } from './screens/khata'
import { CustomerScreen } from './screens/customer'
import { ServicesScreen } from './screens/services'
import { MoreScreen } from './screens/more'
import { StockScreen } from './screens/stock'
import { AddProductScreen } from './screens/add-product'
import { ExpenseScreen } from './screens/expense'
import { TodayScreen } from './screens/today'
import { BankingScreen } from './screens/banking'
import { SuppliersScreen } from './screens/suppliers'
import { PurchaseScreen } from './screens/purchase'
import { GallaScreen } from './screens/galla'
import { StaffScreen } from './screens/staff'
import { ScreenHeader } from './shared'

const TABS = [
  { name: 'home', label: 'होम', icon: Home, match: ['home', 'banking', 'galla'] },
  { name: 'pos', label: 'बिक्री', icon: ShoppingBasket, match: ['pos'] },
  { name: 'khata', label: 'खाते', icon: BookOpen, match: ['khata', 'customer'] },
  { name: 'services', label: 'ऑनलाइन काम', icon: Monitor, match: ['services'] },
  {
    name: 'more',
    label: 'अन्य',
    icon: LayoutGrid,
    match: ['more', 'stock', 'add-product', 'expense', 'today', 'suppliers', 'purchase', 'staff'],
  },
] as const

export function AppShell({ me }: { me: Me }) {
  const [route, setRoute] = useState<Route>({ name: 'home' })
  const go = useCallback(
    (r: Route) => {
      setRoute(canRoute(me, r) ? r : { name: 'home' })
      window.scrollTo({ top: 0 })
    },
    [me],
  )
  const tabs = TABS.filter((t) => canRoute(me, { name: t.name } as Route))
  const allowed = canRoute(me, route)

  return (
    <MeContext.Provider value={me}>
      <NavContext.Provider value={{ route, go }}>
        <div className="mx-auto flex min-h-dvh max-w-3xl flex-col md:flex-row md:max-w-6xl">
          <nav
            aria-label="मुख्य मेनू"
            className="fixed inset-x-0 bottom-0 z-30 border-t bg-card md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-t-0 md:border-r"
          >
            <div className="hidden px-5 py-6 md:block">
              <p className="font-heading text-2xl font-bold text-primary">अपनी दुकान</p>
              <p className="text-sm text-muted-foreground">
                {me.name} · {me.roleHi}
              </p>
            </div>
            <ul
              className="grid md:flex md:flex-col md:gap-1 md:px-3"
              style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
            >
              {tabs.map((t) => {
                const active = (t.match as readonly string[]).includes(route.name)
                const Icon = t.icon
                return (
                  <li key={t.name}>
                    <button
                      type="button"
                      onClick={() => go({ name: t.name } as Route)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-semibold md:min-h-12 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-4 md:text-base',
                        active ? 'text-primary md:bg-secondary' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Icon className="size-6" aria-hidden="true" />
                      <span className="text-center leading-tight">{t.label}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>

          <main className="flex-1 pb-24 md:pb-8">
            {!allowed ? (
              <NotAllowed />
            ) : (
              <>
                {route.name === 'home' && <HomeScreen />}
                {route.name === 'pos' && <PosScreen />}
                {route.name === 'khata' && <KhataScreen intent={route.intent} />}
                {route.name === 'customer' && <CustomerScreen id={route.id} intent={route.intent} />}
                {route.name === 'services' && <ServicesScreen />}
                {route.name === 'more' && <MoreScreen />}
                {route.name === 'stock' && <StockScreen />}
                {route.name === 'add-product' && <AddProductScreen />}
                {route.name === 'expense' && <ExpenseScreen />}
                {route.name === 'today' && <TodayScreen />}
                {route.name === 'banking' && <BankingScreen />}
                {route.name === 'suppliers' && <SuppliersScreen />}
                {route.name === 'purchase' && <PurchaseScreen />}
                {route.name === 'galla' && <GallaScreen />}
                {route.name === 'staff' && <StaffScreen />}
              </>
            )}
          </main>
        </div>
      </NavContext.Provider>
    </MeContext.Provider>
  )
}

function NotAllowed() {
  return (
    <div className="flex flex-col">
      <ScreenHeader title="अनुमति नहीं" back={{ name: 'home' }} />
      <div className="flex flex-col items-center gap-3 px-4 pt-10 text-center">
        <Lock className="size-12 text-muted-foreground" aria-hidden="true" />
        <p className="text-lg">यह काम आपके खाते में चालू नहीं है। दुकान मालिक से पूछें।</p>
      </div>
    </div>
  )
}
