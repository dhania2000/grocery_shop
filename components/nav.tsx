'use client'

import { createContext, useContext } from 'react'

export type Route =
  | { name: 'home' | 'more' | 'stock' | 'expense' | 'today' | 'purchase' | 'galla' | 'staff' | 'accounts' | 'settings' | 'notices' | 'search' | 'sync' }
  | { name: 'pos'; say?: string }
  /** `withdraw`: straight to writing a withdrawal of this many paise (0 = not said). */
  | { name: 'banking'; withdraw?: number }
  /** `write`: straight to the form for a new job, with what was already said. */
  | { name: 'services'; write?: { service?: number; q?: string; customerUuid?: string } }
  | { name: 'khata'; intent?: 'credit' | 'payment' }
  | { name: 'customer'; id: string; intent?: 'credit' | 'payment' }
  | { name: 'product'; id?: string }
  /** parent / type = uuid of the open family; add = start adding a new item, type or variant there. */
  | { name: 'library'; parent?: string; type?: string; q?: string; add?: 'product' | 'type' | 'variant'; /** Choose many at once, or go straight to filling prices. */ setup?: 'start' | 'fill' }
  | { name: 'suppliers'; id?: string }
  | { name: 'sales'; id?: string }
  | { name: 'job'; id: string }
  | { name: 'reports'; key?: string; uuid?: string }

export const NavContext = createContext<{ route: Route; go: (r: Route) => void }>({ route: { name: 'home' }, go: () => {} })
export const useNav = () => useContext(NavContext)
