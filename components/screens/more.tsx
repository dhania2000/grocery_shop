'use client'

import {
  Calculator,
  Database,
  Landmark,
  PackagePlus,
  Receipt,
  Truck,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import { useNav, type Route } from '../nav'
import { ScreenHeader } from '../shared'

const ITEMS: { label: string; hint: string; icon: LucideIcon; to: Route }[] = [
  { label: 'दुकान का माल', hint: 'स्टॉक देखें और माल चढ़ाएँ', icon: Warehouse, to: { name: 'stock' } },
  { label: 'माल खरीदें', hint: 'खरीद की पर्ची, स्टॉक अपने-आप बढ़ेगा', icon: Truck, to: { name: 'purchase' } },
  { label: 'सप्लायर खाते', hint: 'किसको कितना देना बाकी', icon: Users, to: { name: 'suppliers' } },
  { label: 'नया सामान जोड़ें', hint: 'नाम, भाव और स्टॉक', icon: PackagePlus, to: { name: 'add-product' } },
  { label: 'खर्च लिखें', hint: 'बिजली, किराया, घर का खर्च', icon: Receipt, to: { name: 'expense' } },
  { label: 'पैसे निकालें / बैंक', hint: 'AEPS, जमा, रिचार्ज का हिसाब', icon: Landmark, to: { name: 'banking' } },
  { label: 'गल्ले का हिसाब', hint: 'सुबह खोलें, शाम को गिनें', icon: Wallet, to: { name: 'galla' } },
  { label: 'आज का हिसाब', hint: 'बिक्री, कमाई, गल्ला', icon: Calculator, to: { name: 'today' } },
]

export function MoreScreen() {
  const { go } = useNav()
  return (
    <div className="flex flex-col">
      <ScreenHeader title="अन्य" />
      <div className="flex flex-col gap-3 px-4 pt-4">
        {ITEMS.map((it) => {
          const Icon = it.icon
          return (
            <button
              key={it.label}
              type="button"
              onClick={() => go(it.to)}
              className="flex min-h-20 items-center gap-4 rounded-3xl bg-card p-4 text-left shadow-sm"
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground">
                <Icon className="size-7" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-heading text-xl font-bold">{it.label}</span>
                <span className="text-muted-foreground">{it.hint}</span>
              </span>
            </button>
          )
        })}
        <div className="flex gap-4 rounded-3xl border-2 border-dashed p-4">
          <Database className="size-7 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="text-base leading-relaxed text-muted-foreground">
            सारा डेटा इस फ़ोन में सेव होता है, इंटरनेट के बिना भी चलता है। Hostinger पर MySQL डेटाबेस के लिए{' '}
            <code className="font-mono text-foreground">database/apni_dukaan.sql</code> फ़ाइल phpMyAdmin में Import करें।
          </p>
        </div>
      </div>
    </div>
  )
}
