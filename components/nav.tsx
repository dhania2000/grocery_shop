'use client'

import { createContext, useContext } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'pos' }
  | { name: 'khata'; intent?: 'credit' | 'payment' }
  | { name: 'customer'; id: number; intent?: 'credit' | 'payment' }
  | { name: 'services' }
  | { name: 'more' }
  | { name: 'stock' }
  | { name: 'add-product' }
  | { name: 'expense' }
  | { name: 'today' }
  | { name: 'banking' }
  | { name: 'suppliers' }
  | { name: 'purchase' }
  | { name: 'galla' }
  | { name: 'staff' }

export const NavContext = createContext<{ route: Route; go: (r: Route) => void }>({
  route: { name: 'home' },
  go: () => {},
})

export const useNav = () => useContext(NavContext)
