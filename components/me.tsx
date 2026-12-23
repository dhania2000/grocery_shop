'use client'

import { createContext, useContext } from 'react'
import type { Me, Permission } from '@/lib/permissions'

/**
 * Signed-in user, verified on the server for this page load. This drives which screens are shown;
 * server actions re-check permissions themselves and never trust this value.
 */
export const MeContext = createContext<Me | null>(null)

export function useMe() {
  const me = useContext(MeContext)
  const can = (p: Permission) => !!me?.permissions.includes(p)
  return { me, can }
}
