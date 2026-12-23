import type { Route } from '@/components/nav'

/** Permission codes seeded in database/apni_dukaan.sql (permissions table). */
export type Permission =
  | 'sale.create'
  | 'sale.discount'
  | 'sale.price_override'
  | 'sale.return'
  | 'sale.void'
  | 'credit.create'
  | 'credit.collect'
  | 'credit.write_off'
  | 'customer.manage'
  | 'product.manage'
  | 'product.view_cost'
  | 'stock.adjust'
  | 'purchase.manage'
  | 'supplier.pay'
  | 'service.manage'
  | 'banking.manage'
  | 'settlement.manage'
  | 'cash.open_close'
  | 'expense.create'
  | 'report.view'
  | 'report.profit'
  | 'settings.manage'
  | 'user.manage'
  | 'audit.view'
  | 'data.export'

export type Me = {
  id: number
  name: string
  mobile: string
  role: string
  roleHi: string
  permissions: Permission[]
}

/** A route is visible when the user holds ANY of the listed permissions. Empty = everyone. */
export const ROUTE_PERMISSIONS: Record<Route['name'], Permission[]> = {
  home: [],
  more: [],
  pos: ['sale.create'],
  khata: ['customer.manage', 'credit.create', 'credit.collect'],
  customer: ['customer.manage', 'credit.create', 'credit.collect'],
  services: ['service.manage'],
  stock: ['product.manage', 'purchase.manage', 'product.view_cost'],
  'add-product': ['product.manage'],
  expense: ['expense.create'],
  today: ['report.view'],
  banking: ['banking.manage'],
  suppliers: ['supplier.pay', 'purchase.manage'],
  purchase: ['purchase.manage'],
  galla: ['cash.open_close'],
  staff: ['user.manage'],
}

export function canRoute(me: Pick<Me, 'permissions'>, route: Route) {
  const need = ROUTE_PERMISSIONS[route.name]
  if (route.name === 'khata' || route.name === 'customer') {
    if (route.intent === 'credit') return me.permissions.includes('credit.create')
    if (route.intent === 'payment') return me.permissions.includes('credit.collect')
  }
  return need.length === 0 || need.some((p) => me.permissions.includes(p))
}
