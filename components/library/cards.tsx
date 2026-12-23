'use client'

import type { ReactNode } from 'react'
import { CheckCircle2, CircleDashed, PackageX, PlusCircle, Volume2 } from 'lucide-react'
import type { Product } from '@/lib/db'
import { sizeLabel, smallLabel, stateOf, type State } from '@/lib/library'
import { priceUnit, qtyLabel, rupees } from '@/lib/money'
import { cn } from '@/lib/utils'
import { speak } from '@/lib/voice'
import { Pic } from '../kit'

export const Say = ({ text, className }: { text: string; className?: string }) => <button type="button" aria-label={`सुनें: ${text}`} onClick={() => speak(text)} className={cn('flex size-11 shrink-0 items-center justify-center rounded-full border-2 bg-card text-primary', className)}><Volume2 className="size-5" aria-hidden="true" /></button>

const STATE: Record<State, [typeof CheckCircle2, string, string]> = {
  added: [CheckCircle2, 'दुकान में है', 'text-primary'], empty: [PackageX, 'माल खत्म', 'text-destructive'], master: [PlusCircle, 'जोड़ सकते हैं', 'text-muted-foreground'], none: [CircleDashed, 'अभी कुछ नहीं भरा', 'text-muted-foreground'],
}
export function Badge({ state, text }: { state: State; text?: string }) {
  const [Icon, label, tone] = STATE[state]
  return <span className={cn('flex items-center gap-1 text-sm font-semibold', tone)}><Icon className="size-4 shrink-0" aria-hidden="true" />{text ?? label}</span>
}

/** Photo first. The name is spoken by its own button, so opening and hearing never get mixed up. */
export function BigCard({ photo, sample, name, sub, say, badge, onClick, big }: { photo?: string; sample?: boolean; name: string; sub?: ReactNode; say: string; badge?: ReactNode; onClick: () => void; big?: string }) {
  return (
    <div className="relative">
      <button type="button" onClick={onClick} className="flex h-full w-full flex-col gap-1.5 rounded-3xl bg-card p-3 pb-4 text-left shadow-sm active:scale-[0.98]">
        <Pic key={photo} src={photo} alt={name} className={cn('mb-1 aspect-square w-full', sample && photo && 'opacity-70')} />
        {sample && <span className="text-sm text-muted-foreground">{photo ? 'नमूना फोटो' : 'फोटो बाकी'}</span>}
        {big && <span className="font-heading text-3xl font-extrabold leading-tight tabular text-primary">{big}</span>}
        <span className="break-words pr-10 font-heading text-lg font-bold leading-tight">{name}</span>
        {sub && <span className="text-sm text-muted-foreground">{sub}</span>}
        {badge}
      </button>
      <Say text={say} className="absolute right-2 top-2 shadow-sm" />
    </div>
  )
}
export const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{children}</div>

/** An item the shop sells: the size in big figures, then its price and what is left. */
export function VariantCard({ p, photo, onClick }: { p: Product; photo?: string; onClick: () => void }) {
  const big = sizeLabel(p)
  return <BigCard photo={p.image ?? photo} sample={!p.image} big={big} name={p.nameHi} say={`${p.nameHi}, ${p.pricePaise > 0 ? `भाव ${p.pricePaise / 100} रुपये` : 'भाव नहीं लिखा'}`} onClick={onClick}
    sub={<>{smallLabel(p) && <span className="block">{smallLabel(p)}</span>}{p.pricePaise > 0 ? <strong className="text-base tabular text-foreground">{rupees(p.pricePaise)} / {priceUnit(p)}</strong> : <strong className="text-base text-destructive">भाव लिखना बाकी</strong>}</>}
    badge={p.active ? <Badge state={stateOf([p], true)} text={p.stock > 0 ? `${qtyLabel(p, p.stock)} बचा` : undefined} /> : <Badge state="none" text="बंद है" />} />
}
