'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, Delete, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useNav, type Route } from './nav'

export function ScreenHeader({ title, back, action }: { title: string; back?: Route | (() => void); action?: ReactNode }) {
  const { go } = useNav()
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur">
      {back && (
        <button
          type="button"
          onClick={() => (typeof back === 'function' ? back() : go(back))}
          className="flex size-12 items-center justify-center rounded-full bg-card shadow-sm"
          aria-label="वापस"
        >
          <ArrowLeft className="size-6" aria-hidden="true" />
        </button>
      )}
      <h1 className="flex-1 font-heading text-2xl font-bold text-balance">{title}</h1>
      {action}
    </header>
  )
}

/** Accessible bottom sheet: Escape closes, focus moves into the sheet. */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const from = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      const sheets = document.querySelectorAll('[role=dialog]')
      if (sheets[sheets.length - 1] !== ref.current) return
      if (e.key === 'Escape') return close.current()
      if (e.key !== 'Tab') return
      const items = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href]')].filter((x) => x.offsetParent)
      const edge = e.shiftKey ? items[0] : items[items.length - 1]
      if (document.activeElement === edge || (e.shiftKey && document.activeElement === ref.current)) { e.preventDefault(); (e.shiftKey ? items[items.length - 1] : items[0])?.focus() }
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      if (document.querySelectorAll('[role=dialog]').length <= 1) document.body.style.overflow = ''
      from?.focus?.()
    }
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center pb-[var(--keys,0px)] md:items-center">
      <button type="button" aria-label="बंद करें" className="absolute inset-0 bg-foreground/40" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative max-h-[calc(92dvh-var(--keys,0px))] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-5 shadow-xl outline-none animate-in slide-in-from-bottom-8 md:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-heading text-2xl font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex size-12 items-center justify-center rounded-full bg-muted"
            aria-label="बंद करें"
          >
            <X className="size-6" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Large on-screen numeric keypad that edits a rupee string. */
export function Numpad({ value, onChange, label, unit }: { value: string; onChange: (v: string) => void; label: string; /** Shown after the number instead of ₹ before it. */ unit?: string }) {
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1))
    if (k === '.' && value.includes('.')) return
    if (value.includes('.') && value.split('.')[1].length >= 2) return
    if (value.replace('.', '').length >= 7) return
    onChange(value === '0' && k !== '.' ? k : value + k)
  }
  return (
    <div>
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <output
        aria-live="polite"
        className="mb-3 block rounded-2xl bg-muted px-4 py-3 text-right font-heading text-5xl font-bold tabular"
      >
        {unit ? `${value || '0'} ${unit}` : `₹${value || '0'}`}
      </output>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            aria-label={k === 'del' ? 'मिटाएँ' : k}
            className="flex min-h-14 items-center justify-center rounded-2xl border bg-card font-heading text-3xl font-bold active:bg-secondary"
          >
            {k === 'del' ? <Delete className="size-7" aria-hidden="true" /> : k}
          </button>
        ))}
      </div>
    </div>
  )
}

export function BigButton({
  children,
  onClick,
  variant = 'primary',
  disabled,
  className,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'danger' | 'accent' | 'outline'
  disabled?: boolean
  className?: string
  type?: 'button' | 'submit'
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex min-h-14 items-center justify-center gap-2 rounded-2xl px-5 font-heading text-xl font-bold transition-transform active:scale-[0.98] disabled:opacity-40',
        variant === 'primary' && 'bg-primary text-primary-foreground',
        variant === 'danger' && 'bg-destructive text-destructive-foreground',
        variant === 'accent' && 'bg-accent text-accent-foreground',
        variant === 'outline' && 'border-2 bg-card text-foreground',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-base font-semibold">{label}</span>
      {children}
    </label>
  )
}

export const inputClass =
  'min-h-14 w-full rounded-2xl border-2 bg-card px-4 text-lg outline-none focus:border-primary'
