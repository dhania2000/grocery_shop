'use client'

import { createContext, useContext, useEffect, type ComponentProps, type RefObject } from 'react'
import { BigButton } from './shared'

/** What "हाँ" said into the microphone does: the same as the yes button on the screen, and nothing while that is not ready. */
export const YesContext = createContext<RefObject<(() => void) | null> | null>(null)

export function YesButton({ onClick, ...rest }: Omit<ComponentProps<typeof BigButton>, 'onClick'> & { onClick: () => unknown }) {
  const yes = useContext(YesContext)
  useEffect(() => {
    if (!yes) return
    yes.current = rest.disabled ? null : () => void onClick()
    return () => { yes.current = null }
  })
  return <BigButton {...rest} onClick={() => void onClick()} />
}
