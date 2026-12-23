'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Images, Loader2, Mic, Search, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Customer, type Product } from '@/lib/db'
import { saveCustomer, type Method, type Tender } from '@/lib/actions'
import { familyProducts } from '@/lib/library-store'
import { fromPaise, qtyLabel, rupees, toPaise } from '@/lib/money'
import { shrink } from '@/lib/photo'
import { customerFields, productFields, search } from '@/lib/search'
import { upload, useShop } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { getRecognizer, speak } from '@/lib/voice'
import { LiveCamera, ownCamera } from './auth/photo-picker'
import { BigButton, Field, Sheet, inputClass } from './shared'

/** Runs an action with a busy flag; shows its error or success in plain words. Returns true when it worked. */
export function useRun() {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    try {
      await fn()
      if (done) toast.success(done)
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return [busy, run] as const
}

/** Listens once and hands over the words heard. */
/** `onText` gets the sentence once it is complete, and every other way the phone thinks it may have been said. `part` is what is heard so far. */
export function useListen(onText: (t: string, all: string[]) => void) {
  const [on, setOn] = useState(false)
  const [part, setPart] = useState('')
  const stop = useRef<(() => void) | null>(null)
  const drop = useRef<(() => void) | null>(null)
  const tell = useRef(onText)
  useEffect(() => { tell.current = onText })
  // Nothing said after the screen is gone may still act.
  useEffect(() => () => drop.current?.(), [])
  const start = (quiet = false) => {
    const r = getRecognizer()
    if (!r) return quiet ? undefined : void toast.error('इस फ़ोन/ब्राउज़र में आवाज़ नहीं चलती। Chrome में खोलें या लिखें।')
    let sofar = ''
    let told = false
    const say = (all: string[]) => { if (told || !all[0]) return; told = true; tell.current(all[0], all) }
    speak('')
    setPart('')
    r.onresult = (e) => {
      const list = Array.from(e.results)
      sofar = list.map((x) => x[0]?.transcript ?? '').join(' ').trim()
      setPart(sofar)
      const last = list[list.length - 1]
      if (last && last.isFinal !== false) say(list.length > 1 ? [sofar] : [...new Set(Array.from(last).map((x) => x.transcript.trim()).filter(Boolean))])
    }
    r.onerror = (e) => { setOn(false); if (!quiet && !told) toast.error(e.error === 'not-allowed' ? 'माइक की अनुमति चालू करें' : e.error === 'network' ? 'आवाज़ के लिए इंटरनेट चाहिए, अभी लिखें' : 'आवाज़ समझ नहीं आई, फिर से बोलें') }
    // Some phones stop without ever calling the sentence complete.
    r.onend = () => { setOn(false); say([sofar]) }
    stop.current = () => r.stop()
    drop.current = () => { told = true; r.stop() }
    try { r.start(); setOn(true) } catch { setOn(false) }
  }
  const toggle = () => (on ? stop.current?.() : start())
  return [on, toggle, part, start] as const
}

export function MicButton({ onText, label = 'बोलकर लिखें', className }: { onText: (t: string) => void; label?: string; className?: string }) {
  const [on, toggle] = useListen(onText)
  return (
    <button type="button" onClick={toggle} aria-label={on ? 'सुन रहे हैं, रोकें' : label} aria-pressed={on} className={cn('flex size-14 shrink-0 items-center justify-center rounded-2xl', on ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground', className)}>
      <Mic className="size-6" aria-hidden="true" />
    </button>
  )
}

/** Search with a microphone. Used for every item, customer and supplier list in the app. */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={cn(inputClass, 'px-12 [&::-webkit-search-cancel-button]:hidden')} />
        {value && <button type="button" aria-label="खोज मिटाएँ" onClick={() => onChange('')} className="absolute right-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center"><X className="size-5" aria-hidden="true" /></button>}
      </div>
      <MicButton label="बोलकर खोजें" onText={(t) => onChange(t.replace(/[।.?]/g, '').replace(/\s*(खोजो|ढूंढो|ढूँढो|दिखाओ|बताओ|का खाता|का भाव)\s*$/, '').trim())} />
    </div>
  )
}

export function Chips<T extends string | number>({ options, value, onChange, label }: { options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cn('min-h-12 shrink-0 rounded-full border-2 px-4 text-base font-semibold', v === value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{l}</button>
      ))}
    </div>
  )
}

export function Text({ label, value, onChange, type = 'text', mic, area, ...rest }: { label: string; value: string; onChange: (v: string) => void; type?: string; mic?: boolean; area?: boolean; placeholder?: string; maxLength?: number; inputMode?: 'numeric' | 'tel' | 'text' | 'decimal'; autoComplete?: string; /** "en": a code or name in English letters, so the Hindi keyboard stays away. */ lang?: 'en' }) {
  const box = area ? <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={2} className={cn(inputClass, 'py-3')} {...rest} /> : <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} {...rest} />
  return mic ? (
    <div className="flex items-end gap-2">
      <div className="flex-1"><Field label={label}>{box}</Field></div>
      <MicButton label={`${label} बोलें`} onText={(t) => onChange(t.replace(/[।.]$/, ''))} />
    </div>
  ) : <Field label={label}>{box}</Field>
}
export const Mobile = ({ value, onChange, label = 'मोबाइल नंबर' }: { value: string; onChange: (v: string) => void; label?: string }) => <Text label={label} type="tel" inputMode="numeric" value={value} onChange={(v) => onChange(v.replace(/\D/g, '').slice(0, 10))} />
/** Rupee input as text; the caller keeps the string and converts with toPaise. */
export const Rs = ({ label, value, onChange, placeholder = '0' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) => <Text label={`${label} (₹)`} inputMode="decimal" placeholder={placeholder} value={value} onChange={(v) => onChange(v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d\d).+/, '$1'))} />
export function Select({ label, value, onChange, children }: { label: string; value: string | number; onChange: (v: string) => void; children: ReactNode }) {
  return <Field label={label}><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>{children}</select></Field>
}
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex min-h-12 items-center gap-3 text-lg"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-7 shrink-0 accent-primary" />{label}</label>
}

/** end: a button of its own at the right edge, inside the same card (a button cannot hold another one). */
export function Row({ title, sub, right, rightSub, onClick, tone, icon, end }: { end?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; rightSub?: ReactNode; onClick?: () => void; tone?: 'bad' | 'good'; icon?: ReactNode }) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1"><span className="block break-words font-heading text-lg font-bold leading-snug">{title}</span>{sub && <span className="block break-words text-base text-muted-foreground">{sub}</span>}</span>
      {(right || rightSub) && <span className="shrink-0 text-right"><span className={cn('block font-heading text-xl font-bold tabular', tone === 'bad' && 'text-destructive', tone === 'good' && 'text-primary')}>{right}</span>{rightSub && <span className="block text-sm text-muted-foreground">{rightSub}</span>}</span>}
    </>
  )
  const cls = 'flex w-full min-h-16 items-center gap-3 rounded-2xl bg-card p-4 text-left shadow-sm'
  if (end) return <div className="flex min-h-20 items-stretch rounded-2xl bg-card shadow-sm"><button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-4 pl-4 pr-4 text-left">{body}</button>{end}</div>
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-3xl border-2 border-dashed p-8 text-center text-lg text-muted-foreground">{children}</p>
export const Page = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-4 px-4 pt-4">{children}</div>
export const Card = ({ title, children }: { title?: string; children: ReactNode }) => <section className="flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm">{title && <h2 className="font-heading text-xl font-bold">{title}</h2>}{children}</section>
export const Note = ({ children, bad }: { children: ReactNode; bad?: boolean }) => <p className={cn('rounded-2xl p-3 text-base font-semibold', bad ? 'bg-destructive/10 text-destructive' : 'bg-accent/25')}>{children}</p>
export const Spin = () => <Loader2 className="mx-auto mt-10 size-10 animate-spin text-primary" aria-label="खुल रहा है" />

/** Long lists stay fast on a cheap phone: show a page, then more on demand. */
export function More<T>({ list, children, step = 60 }: { list: T[]; children: (x: T) => ReactNode; step?: number }) {
  const [n, setN] = useState(step)
  return <>{list.slice(0, n).map(children)}{list.length > n && <BigButton variant="outline" className="col-span-full" onClick={() => setN(n + step)}>और दिखाएँ ({list.length - n})</BigButton>}</>
}

/** Asks for a yes, and for a reason when the change needs one. */
export function Confirm({ open, onClose, title, children, reason, yes, danger, onYes }: { open: boolean; onClose: () => void; title: string; children?: ReactNode; reason?: boolean; yes: string; danger?: boolean; onYes: (reason: string) => Promise<unknown> }) {
  const [why, setWhy] = useState('')
  const [busy, run] = useRun()
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        {children}
        {reason && <Text label="कारण" value={why} onChange={setWhy} mic />}
        <BigButton variant={danger ? 'danger' : 'primary'} disabled={busy || (reason && why.trim().length < 3)} onClick={async () => { if (await run(() => onYes(why.trim()))) { setWhy(''); onClose() } }}>{yes}</BigButton>
        <BigButton variant="outline" onClick={onClose}>नहीं</BigButton>
      </div>
    </Sheet>
  )
}

export const METHOD: Record<string, string> = { cash: 'नकद', upi: 'UPI', bank: 'बैंक', wallet: 'वॉलेट', khata: 'खाते में' }
export const methodKey = (m: Method) => `${m.method}:${m.accountId ?? ''}`
export function MethodPicker({ value, onChange, only, label = 'पैसे कैसे' }: { value: Method; onChange: (m: Method) => void; only?: Method['method'][]; label?: string }) {
  const shop = useShop()
  const list: [Method, string][] = [[{ method: 'cash' }, 'नकद'], [{ method: 'upi' }, 'UPI'], ...(shop?.banks ?? []).filter((b) => b.active).map((b): [Method, string] => [{ method: 'bank', accountId: b.id }, b.name]), ...(shop?.wallets ?? []).filter((w) => w.active).map((w): [Method, string] => [{ method: 'wallet', accountId: w.id }, w.name])]
  const shown = list.filter(([m]) => !only || only.includes(m.method))
  return <Chips label={label} options={shown.map(([m, l]) => [methodKey(m), l] as const)} value={methodKey(value)} onChange={(k) => onChange(shown.find(([m]) => methodKey(m) === k)![0])} />
}

/** Several ways of paying in one go; whatever is not covered is shown by the caller. */
export function TenderEditor({ value, onChange, total }: { value: Tender[]; onChange: (t: Tender[]) => void; total: number }) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  return (
    <div className="flex flex-col gap-3">
      {value.map((t, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-2xl border-2 p-3">
          <MethodPicker value={t} onChange={(m) => onChange(value.map((x, j) => (j === i ? { ...m, paise: x.paise } : x)))} />
          <div className="flex items-end gap-2">
            <div className="flex-1"><Rs label="रकम" value={draft[i] ?? fromPaise(t.paise)} onChange={(v) => { setDraft({ ...draft, [i]: v }); onChange(value.map((x, j) => (j === i ? { ...x, paise: toPaise(v) } : x))) }} /></div>
            <button type="button" aria-label="हटाएँ" className="flex size-14 items-center justify-center rounded-2xl bg-muted" onClick={() => { setDraft({}); onChange(value.filter((_, j) => j !== i)) }}><X className="size-6" aria-hidden="true" /></button>
          </div>
        </div>
      ))}
      <BigButton variant="outline" onClick={() => onChange([...value, { method: value.some((v) => v.method === 'cash') ? 'upi' : 'cash', paise: Math.max(0, total - value.reduce((s, t) => s + t.paise, 0)) }])}>+ {value.length ? 'दूसरे तरीके से भी' : 'पैसे जोड़ें'}</BigButton>
    </div>
  )
}

/** Asks first: a new picture from the camera, or one that is already there. */
export function PhotoButton({ kind, onDone, label = 'फोटो लगाएँ', job, name, pdf }: { kind: string; onDone: (f: { id: number; url: string }) => void; label?: string; job?: string; name?: string; pdf?: boolean }) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<'ask' | 'live' | null>(null)
  const [busy, run] = useRun()
  const save = (f: File) => void run(async () => onDone(await upload(kind, await shrink(f, kind === 'document' || kind === 'bill' ? 1600 : 700), { job, name })), 'फ़ाइल जुड़ गई')
  const take = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) save(f) }
  const choose = (input: HTMLInputElement | null) => { input?.click(); setOpen(null) }
  return (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label={`${label}: कैमरे से`} onChange={take} />
      <input ref={gallery} type="file" accept={pdf ? 'image/*,application/pdf' : 'image/*'} className="hidden" aria-label={`${label}: गैलरी से`} onChange={take} />
      <button type="button" disabled={busy} onClick={() => setOpen('ask')} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 bg-card px-4 text-lg font-semibold disabled:opacity-50">{busy ? <Loader2 className="size-6 animate-spin" aria-hidden="true" /> : <Camera className="size-6" aria-hidden="true" />}{label}</button>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={label}>
        {open === 'live' ? <LiveCamera whole onClose={(problem) => { setOpen(null); if (problem) toast.error(problem) }} onPhoto={(b) => { setOpen(null); save(new File([b], 'photo.jpg', { type: 'image/jpeg' })) }} /> : (
          <div className="flex flex-col gap-3">
            <BigButton onClick={() => (ownCamera() ? choose(camera.current) : setOpen('live'))}><Camera className="size-6" aria-hidden="true" />कैमरे से खींचें</BigButton>
            <BigButton variant="outline" onClick={() => choose(gallery.current)}><Images className="size-6" aria-hidden="true" />{pdf ? 'गैलरी या PDF से चुनें' : 'गैलरी से चुनें'}</BigButton>
          </div>
        )}
      </Sheet>
    </>
  )
}
/** Plain img on purpose: uploaded photos need the login cookie, which an image proxy would not send. */
export function Pic({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  const [bad, setBad] = useState(false)
  if (!src || bad) return <span aria-hidden="true" className={cn('flex items-center justify-center rounded-2xl bg-secondary font-heading text-2xl font-bold text-secondary-foreground', className)}>{alt.slice(0, 1)}</span>
  // Photos of the shared library come in three sizes; the phone takes the smallest that is sharp enough.
  const own = /^\/products\/[a-z0-9-]+\/[a-z0-9-]+\.webp$/.test(src) ? src.slice(0, -5) : ''
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} {...(own ? { srcSet: `${own}-128.webp 128w, ${own}-256.webp 256w, ${src} 512w`, sizes: 'auto, 45vw' } : {})} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} className={cn('rounded-2xl bg-white object-cover', className)} />
}

export const useProducts = (all = false) => { const l = useLiveQuery(familyProducts, []); return useMemo(() => l?.filter((p) => all || p.active), [l, all]) }
export const useCustomers = () => useLiveQuery(() => db.customers.orderBy('uuid').toArray().then((l) => l.sort((a, b) => a.name.localeCompare(b.name, 'hi'))), [])

export function CustomerPicker({ onPick, allowNew = true, heard = '' }: { onPick: (c: Customer) => void; allowNew?: boolean; /** The name that was spoken, for a new customer. */ heard?: string }) {
  const list = useCustomers()
  const [q, setQ] = useState('')
  const [mobile, setMobile] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, run] = useRun()
  const shown = useMemo(() => search(list ?? [], q, customerFields), [list, q])
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="ग्राहक का नाम या मोबाइल" />
      {allowNew && !adding && <BigButton variant="outline" onClick={() => { if (!q) setQ(heard); setAdding(true) }}><UserPlus className="size-6" aria-hidden="true" />नया ग्राहक{(q || heard) && `: ${q || heard}`}</BigButton>}
      {adding && (
        <Card>
          <Text label="ग्राहक का नाम" value={q} onChange={setQ} mic />
          <Mobile label="मोबाइल (ज़रूरी नहीं)" value={mobile} onChange={setMobile} />
          <BigButton disabled={busy || !q.trim()} onClick={() => void run(async () => { const id = await saveCustomer({ name: q, type: 'udhar', mobile }); onPick((await db.customers.get(id))!) })}>जोड़ें और चुनें</BigButton>
        </Card>
      )}
      <div className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto">
        {shown.slice(0, 40).map((c) => <Row key={c.uuid} title={c.name} sub={[c.nickname, c.village, c.mobile].filter(Boolean).join(' · ')} right={c.balancePaise ? rupees(Math.abs(c.balancePaise)) : undefined} rightSub={c.balancePaise > 0 ? 'बाकी' : c.balancePaise < 0 ? 'जमा' : undefined} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => onPick(c)} />)}
        {list && !shown.length && <p className="p-4 text-center text-muted-foreground">कोई ग्राहक नहीं मिला</p>}
      </div>
    </div>
  )
}
export function ProductPicker({ onPick }: { onPick: (p: Product) => void }) {
  const list = useProducts()
  const [q, setQ] = useState('')
  const shown = useMemo(() => search(list ?? [], q, productFields), [list, q])
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
      <div className="flex max-h-[55dvh] flex-col gap-2 overflow-y-auto">
        {shown.slice(0, 40).map((p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-12" />} title={p.nameHi} sub={`${qtyLabel(p, p.stock)} बचा`} right={rupees(p.pricePaise)} onClick={() => onPick(p)} />)}
        {list && !shown.length && <p className="p-4 text-center text-muted-foreground">यह सामान सूची में नहीं है</p>}
      </div>
    </div>
  )
}
