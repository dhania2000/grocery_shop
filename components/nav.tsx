'use client'

import { createContext, useContext } from 'react'

export type Route =
  | { name: 'home' | 'more' | 'services' | 'stock' | 'expense' | 'today' | 'banking' | 'purchase' | 'galla' | 'staff' | 'accounts' | 'settings' | 'notices' | 'search' | 'sync' }
  | { name: 'pos'; say?: string; calc?: boolean }
  | { name: 'khata'; intent?: 'credit' | 'payment' }
  | { name: 'customer'; id: string; intent?: 'credit' | 'payment' }
  | { name: 'product'; id?: string }
  | { name: 'suppliers'; id?: string }
  | { name: 'sales'; id?: string }
  | { name: 'job'; id: string }
  | { name: 'reports'; key?: string; uuid?: string }

export const NavContext = createContext<{ route: Route; go: (r: Route) => void }>({ route: { name: 'home' }, go: () => {} })
export const useNav = () => useContext(NavContext)
