'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { Printer, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Customer, type Sale } from '@/lib/db'
import { dueMessage } from '@/lib/due-message'
import { rupees, timeHi } from '@/lib/money'
import { send, useShop, type getRef } from '@/lib/sync'
import { BigButton } from '../shared'
import { useMe } from '../me'

type Shop = NonNullable<Awaited<ReturnType<typeof getRef>>>

export function receiptText(s: Sale, shop: Shop, c?: Customer) {
  return [`*${shop.shop.nameHi || shop.shop.name}*`, `बिल ${s.invoiceNo ?? ''} · ${timeHi(s.createdAt)}`, ...s.items.map((i) => `${i.name} ${i.qtyLabel} = ${rupees(i.linePaise)}`), ...(s.discountPaise ? [`छूट: ${rupees(s.discountPaise)}`] : []), `*कुल: ${rupees(s.totalPaise)}*`, ...(s.creditPaise ? [`उधार: ${rupees(s.creditPaise)}`] : []), ...(c && c.balancePaise > 0 ? [`अब कुल बाकी: ${rupees(c.balancePaise)}`] : []), shop.settings.receipt_footer].filter(Boolean).join('\n')
}

export const WhatsAppIcon = ({ className }: { className?: string }) => <svg viewBox="0 0 24 24" fill="#25D366" className={className} aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" /></svg>

/** Opens WhatsApp with the text filled in; the shopkeeper presses send there. */
export function openWhatsApp(text: string, mobile?: string, log?: { customerUuid?: string; template: string }) {
  window.open(`https://wa.me/${mobile ? `91${mobile}` : ''}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  if (mobile && log) void send('message.log', { customerUuid: log.customerUuid ?? null, mobile, template: log.template, body: text.slice(0, 1000) }).catch(() => {})
}

/** The reminder of what is due, ready in WhatsApp. Says why when it cannot be sent. */
export function remindDue(c: Customer, shop?: { shop: { name: string; nameHi?: string | null }; settings: Record<string, string> }) {
  if (!c.mobile) return toast.error('इस ग्राहक का मोबाइल नंबर नहीं है')
  if (!c.consent) return toast.error('पहले "बदलें" में जाकर WhatsApp की अनुमति चालू करें')
  openWhatsApp(dueMessage({ name: c.name, shop: shop?.shop.nameHi || shop?.shop.name || 'अपनी दुकान', due: c.balancePaise, upi: shop?.settings.upi_id }), c.mobile, { customerUuid: c.uuid, template: 'due_reminder' })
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
