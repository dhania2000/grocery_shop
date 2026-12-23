'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { Printer, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Customer, type Sale } from '@/lib/db'
import { rupees, timeHi } from '@/lib/money'
import { send, useShop, type getRef } from '@/lib/sync'
import { BigButton } from '../shared'
import { useMe } from '../me'

type Shop = NonNullable<Awaited<ReturnType<typeof getRef>>>

export function receiptText(s: Sale, shop: Shop, c?: Customer) {
  return [`*${shop.shop.nameHi || shop.shop.name}*`, `बिल ${s.invoiceNo ?? ''} · ${timeHi(s.createdAt)}`, ...s.items.map((i) => `${i.name} ${i.qtyLabel} = ${rupees(i.linePaise)}`), ...(s.discountPaise ? [`छूट: ${rupees(s.discountPaise)}`] : []), `*कुल: ${rupees(s.totalPaise)}*`, ...(s.creditPaise ? [`उधार: ${rupees(s.creditPaise)}`] : []), ...(c && c.balancePaise > 0 ? [`अब कुल बाकी: ${rupees(c.balancePaise)}`] : []), shop.settings.receipt_footer].filter(Boolean).join('\n')
}

/** Opens WhatsApp with the text filled in; the shopkeeper presses send there. */
export function openWhatsApp(text: string, mobile?: string, log?: { customerUuid?: string; template: string }) {
  window.open(`https://wa.me/${mobile ? `91${mobile}` : ''}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  if (mobile && log) void send('message.log', { customerUuid: log.customerUuid ?? null, mobile, template: log.template, body: text.slice(0, 1000) }).catch(() => {})
}

/** size: 58 or 80 mm roll, or a full page. */
export function printArea(size: string) {
  const st = document.createElement('style')
  st.textContent = size === 'A4' ? '@page{size:A4;margin:12mm}' : `@page{size:${size}mm auto;margin:2mm}.print-area{width:${Number(size) - 6}mm!important}`
  document.head.append(st)
  window.print()
  setTimeout(() => st.remove(), 1000)
}

export function Receipt({ id, copy }: { id: string; copy?: boolean }) {
  const sale = useLiveQuery(() => db.sales.get(id), [id])
  const customer = useLiveQuery(async () => (sale?.customerUuid ? db.customers.get(sale.customerUuid) : undefined), [sale?.customerUuid])
  const shop = useShop()
  const { can } = useMe()
  if (!sale || !shop) return null
  const width = shop.settings.receipt_width || '58'
  const line = (a: string, b: string, big?: boolean) => <div className={`flex justify-between gap-2 ${big ? 'border-y border-dashed border-black py-1 text-lg font-bold' : ''}`}><span>{a}</span><span className="tabular">{b}</span></div>
  return (
    <div className="flex flex-col gap-4">
      <article className="print-area mx-auto w-full max-w-sm bg-white p-3 text-sm leading-snug text-black" aria-label="पर्ची">
        <header className="mb-2 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shop.settings.logo && <img src={shop.settings.logo} alt="" className="mx-auto mb-1 h-12 object-contain" />}
          <p className="font-heading text-xl font-bold">{shop.shop.nameHi || shop.shop.name}</p>
          <p>{[shop.shop.address, shop.shop.village, shop.shop.district].filter(Boolean).join(', ')}</p>
          {shop.shop.mobile && <p>मो. {shop.shop.mobile}</p>}
          {shop.settings.gst_enabled === '1' && shop.shop.gstin && <p>GSTIN {shop.shop.gstin}</p>}
          {shop.settings.receipt_header && <p>{shop.settings.receipt_header}</p>}
        </header>
        <div className="mb-1 border-y border-dashed border-black py-1">
          {line(sale.invoiceNo ? `बिल ${sale.invoiceNo}` : 'बिल नंबर इंटरनेट आने पर मिलेगा', timeHi(sale.createdAt))}
          {customer && <p>ग्राहक: {customer.name}</p>}
          {copy && <p className="font-bold">दूसरी कॉपी</p>}
          {sale.status === 'voided' && <p className="text-lg font-bold">यह बिल रद्द है</p>}
        </div>
        <ul>{sale.items.map((i, n) => <li key={n} className="py-0.5"><div className="font-semibold">{i.name}{i.free && ' (मुफ्त)'}</div>{line(`${i.qtyLabel} × ${rupees(i.unitPricePaise)}${i.discountPaise ? ` − ${rupees(i.discountPaise)}` : ''}`, rupees(i.linePaise))}</li>)}</ul>
        {sale.discountPaise > 0 && line('कुल छूट', rupees(sale.discountPaise))}
        {sale.roundPaise !== 0 && line('राउंड', rupees(sale.roundPaise))}
        {line('कुल', rupees(sale.totalPaise), true)}
        {sale.taxPaise > 0 && line('इसमें GST', rupees(sale.taxPaise))}
        {sale.cashPaise > 0 && line('नकद', rupees(sale.cashPaise))}
        {sale.upiPaise > 0 && line('UPI', rupees(sale.upiPaise))}
        {sale.creditPaise > 0 && line('उधार', rupees(sale.creditPaise))}
        {customer && customer.balancePaise > 0 && line('अब कुल बाकी', rupees(customer.balancePaise))}
        <p className="mt-2 text-center">{shop.settings.receipt_footer}</p>
      </article>
      <div className="no-print grid grid-cols-2 gap-3">
        <BigButton variant="outline" onClick={() => printArea(width)}><Printer className="size-6" aria-hidden="true" />छापें</BigButton>
        <BigButton variant="outline" onClick={() => {
          if (customer?.mobile && !customer.consent) toast.info('इस ग्राहक से WhatsApp की अनुमति नहीं ली गई, पहले पूछ लें')
          openWhatsApp(receiptText(sale, shop, customer), customer?.mobile, can('customer.manage') ? { customerUuid: customer?.uuid, template: 'receipt' } : undefined)
        }}><Share2 className="size-6" aria-hidden="true" />WhatsApp</BigButton>
        <button type="button" onClick={() => printArea('A4')} className="col-span-2 min-h-12 text-base font-semibold text-primary underline">बड़े कागज़ पर छापें या PDF बनाएँ</button>
      </div>
    </div>
  )
}
