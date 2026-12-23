'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Delete, Keyboard } from 'lucide-react'
import { erase, insert, LATIN, LETTERS, MATRAS, matraFace, SIGNS, takesMatra, VOWELS } from '@/lib/hindi-keys'
import { loadPrefs, setPrefs, usePrefs } from '@/lib/prefs'
import { cn } from '@/lib/utils'

type Box = HTMLInputElement | HTMLTextAreaElement
/** Ordinary writing only. Numbers, e-mail, passwords and codes in English letters (lang="en") keep the phone's own keyboard. */
function boxOf(t: EventTarget | null): Box | null {
  if (!(t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && ['text', 'search'].includes(t.type)))) return null
  const mode = t.getAttribute('inputmode')
  return t.readOnly || t.disabled || t.lang === 'en' || (mode && mode !== 'text' && !t.dataset.hindi) ? null : t
}
const hold = (el: Box) => { el.setAttribute('inputmode', 'none'); el.dataset.hindi = '1' }
const release = (el: Box) => { el.removeAttribute('inputmode'); delete el.dataset.hindi }

/**
 * A Hindi keyboard of the app's own: a web page cannot switch the language of the phone's keyboard.
 * It opens when a writing box is tapped on a touch phone, holds the phone's keyboard back, and writes into the box like any keyboard would.
 */
export function HindiKeyboard() {
  // Remembered on this phone until the other one is chosen, on the keyboard itself.
  const phone = !usePrefs().hindiKeys
  const [box, setBox] = useState<Box | null>(null)
  const [layer, setLayer] = useState<'hi' | 'en' | 'num'>('hi')
  const [caps, setCaps] = useState(false)
  const [before, setBefore] = useState('')
  const [top, setTop] = useState(0)
  const pad = useRef<HTMLDivElement>(null)
  const phoneNow = useRef(false)
  phoneNow.current = phone
  useEffect(loadPrefs, [])

  const look = useCallback((el: Box | null) => setBefore(el ? el.value.slice(0, el.selectionStart ?? el.value.length) : ''), [])
  const close = useCallback(() => { setBox(null); setLayer('hi'); setCaps(false) }, [])

  useEffect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return
    // Before the box is focused, or the phone's keyboard flashes up first.
    const early = (e: Event) => { const el = boxOf(e.target) ?? boxOf((e.target as Element).closest?.('label')?.control ?? null); if (el && !phoneNow.current) hold(el) }
    // Only a tap opens it. Focus that comes back by itself, as after closing a sheet, does not.
    const tap = (e: Event) => { const el = boxOf(e.target); if (el) setTimeout(() => { if (document.activeElement !== el) return; if (!phoneNow.current) hold(el); setBox(el); look(el) }) }
    document.addEventListener('pointerdown', early, true)
    document.addEventListener('click', tap, true)
    return () => { document.removeEventListener('pointerdown', early, true); document.removeEventListener('click', tap, true) }
  }, [look])

  // It belongs to one box: gone, or left for something else, and the keyboard goes too.
  useEffect(() => {
    if (!box) return
    const seen = () => look(box)
    const gone = setInterval(() => { if (!box.isConnected || document.activeElement !== box) close() }, 150)
    document.addEventListener('selectionchange', seen)
    box.addEventListener('input', seen)
    return () => { clearInterval(gone); document.removeEventListener('selectionchange', seen); box.removeEventListener('input', seen) }
  }, [box, look, close])

  const shown = !!box && !phone
  useEffect(() => {
    const root = document.documentElement
    if (!shown) return
    const fit = () => root.style.setProperty('--keys', `${pad.current?.offsetHeight ?? 0}px`)
    fit()
    root.dataset.keys = '1'
    const o = new ResizeObserver(fit)
    if (pad.current) o.observe(pad.current)
    const t = setTimeout(() => box!.scrollIntoView({ block: 'center' }), 50)
    // The phone's back button puts the keyboard away first (see app-shell).
    addEventListener('ad-keys-close', close)
    return () => { o.disconnect(); clearTimeout(t); removeEventListener('ad-keys-close', close); root.style.removeProperty('--keys'); delete root.dataset.keys }
  }, [shown, box, close])

  // With the phone's keyboard open, the way back to Hindi floats just above it.
  useEffect(() => {
    if (!box || !phone || !window.visualViewport) return
    const v = window.visualViewport
    const place = () => setTop(v.offsetTop + v.height - 60)
    place()
    v.addEventListener('resize', place)
    v.addEventListener('scroll', place)
    return () => { v.removeEventListener('resize', place); v.removeEventListener('scroll', place) }
  }, [box, phone])

  const write = (f: (v: { value: string; from: number; to: number }) => { value: string; at: number }) => {
    if (!box) return
    const old = box.value
    const from = box.selectionStart ?? old.length
    const r = f({ value: old, from, to: box.selectionEnd ?? from })
    if (r.value === old) return
    // The browser's own setter, so that React sees the change as typed.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, r.value)
    box.setSelectionRange(r.at, r.at)
    box.dispatchEvent(new InputEvent('input', { bubbles: true }))
    // A box may tidy up what was typed; then the end is the right place.
    if (box.value === r.value) box.setSelectionRange(r.at, r.at)
    look(box)
  }
  const type = (t: string) => { write((v) => insert(v, t, box?.maxLength ?? -1)); if (caps) setCaps(false) }
  const swap = (toPhone: boolean) => {
    if (!box) return
    const el = box
    phoneNow.current = toPhone
    setPrefs({ hindiKeys: !toPhone })
    if (toPhone) release(el); else hold(el)
    // Only a fresh focus makes the phone look again at which keyboard is wanted.
    el.blur()
    el.focus()
  }

  if (!box) return null
  if (phone) return <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => swap(false)} style={{ top }} className="fixed right-2 z-[70] flex min-h-12 items-center gap-2 rounded-full bg-primary px-4 font-bold text-primary-foreground shadow-xl"><Keyboard className="size-5" aria-hidden="true" />हिंदी कीबोर्ड</button>

  const matra = takesMatra(before)
  return (
    <div ref={pad} role="group" aria-label="हिंदी कीबोर्ड" className="fixed inset-x-0 bottom-0 z-[70] border-t-2 bg-secondary px-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 shadow-2xl" style={{ touchAction: 'manipulation' }}>
      <div className="mx-auto flex max-w-2xl flex-col gap-1">
        {layer === 'hi' && (
          <>
            <div className="grid grid-cols-8 gap-1 landscape:grid-cols-[repeat(16,minmax(0,1fr))]">
              {(matra ? MATRAS : VOWELS).map((k) => <Key key={k} name={k === '्' ? 'आधा अक्षर' : matra ? matraFace(before, k) : k} onPress={() => type(k)} className="bg-accent/40">{matra ? matraFace(before, k) : k}</Key>)}
            </div>
            <div className="grid grid-cols-8 gap-1 landscape:grid-cols-[repeat(20,minmax(0,1fr))]">{LETTERS.map((k) => <Key key={k} name={k} onPress={() => type(k)}>{k}</Key>)}</div>
          </>
        )}
        {layer === 'en' && LATIN.map((r, n) => (
          <div key={r} className="flex justify-center gap-1">
            {n === 2 && <Key name="बड़े अक्षर" pressed={caps} onPress={() => setCaps(!caps)} className={cn('max-w-14', caps && 'bg-primary text-primary-foreground')}>⇧</Key>}
            {[...r].map((c) => { const k = caps ? c.toUpperCase() : c; return <Key key={c} name={k} onPress={() => type(k)} className="max-w-14">{k}</Key> })}
          </div>
        ))}
        {layer === 'num' && SIGNS.map((r) => <div key={r} className="flex justify-center gap-1">{[...r].map((k) => <Key key={k} name={k} onPress={() => type(k)} className="max-w-14">{k}</Key>)}</div>)}
        <div className="flex gap-1">
          <Key name={layer === 'num' ? 'हिंदी अक्षर' : 'गिनती'} onPress={() => setLayer(layer === 'num' ? 'hi' : 'num')} className="text-base">{layer === 'num' ? 'कखग' : '123'}</Key>
          <Key name={layer === 'en' ? 'हिंदी अक्षर' : 'अंग्रेज़ी अक्षर'} onPress={() => setLayer(layer === 'en' ? 'hi' : 'en')} className="text-base">{layer === 'en' ? 'कखग' : 'ABC'}</Key>
          <Key name="फ़ोन का कीबोर्ड" tap onPress={() => swap(true)}><Keyboard className="size-6" aria-hidden="true" /></Key>
          <Key name="खाली जगह" onPress={() => type(' ')} className="flex-[2.5] text-sm text-muted-foreground">जगह</Key>
          <Key name="मिटाएँ" repeat onPress={() => write(erase)}><Delete className="size-6" aria-hidden="true" /></Key>
          <Key name="कीबोर्ड बंद करें" tap onPress={() => { box.blur(); close() }} className="bg-primary text-primary-foreground"><ChevronDown className="size-7" aria-hidden="true" /></Key>
        </div>
      </div>
    </div>
  )
}

/** Acts as the finger comes down, so quick typing with two thumbs loses nothing. `tap`: only on a full tap, for keys that open or close something. */
function Key({ name, onPress, children, className, repeat, tap, pressed }: { name: string; onPress: () => void; children: ReactNode; className?: string; repeat?: boolean; tap?: boolean; pressed?: boolean }) {
  const act = useRef(onPress)
  act.current = onPress
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  const again = (ms: number) => { timer.current = setTimeout(() => { act.current(); again(70) }, ms) }
  return (
    <button type="button" aria-label={name} aria-pressed={pressed} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { if (tap || e.button) return; act.current(); if (repeat) again(450) }} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      // A screen reader or a real keyboard clicks without a finger.
      onClick={(e) => { if (tap || e.detail === 0) act.current() }}
      className={cn('flex h-10 min-w-0 flex-1 select-none items-center justify-center rounded-lg bg-card font-heading text-xl font-bold shadow-sm active:bg-primary active:text-primary-foreground', className)}>{children}</button>
  )
}
