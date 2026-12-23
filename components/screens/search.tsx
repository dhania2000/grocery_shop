'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { JOB_STATUS } from '@/lib/core'
import { db } from '@/lib/db'
import { familyProducts } from '@/lib/library-store'
import { priceUnit, qtyLabel, rupees } from '@/lib/money'
import { canRoute } from '@/lib/permissions'
import { customerFields, productFields, search } from '@/lib/search'
import { Empty, Page, Pic, Row, SearchBox } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { ScreenHeader } from '../shared'

/** One search over everything this user may open: items, customers, bills, jobs, suppliers. */
export function Results({ q }: { q: string }) {
  const { me } = useMe()
  const { go } = useNav()
  const all = useLiveQuery(async () => ({ p: await familyProducts(), c: await db.customers.toArray(), s: await db.suppliers.toArray(), j: await db.services.toArray(), b: await db.sales.filter((x) => !!x.invoiceNo).toArray() }), [])
  if (!all || !me) return null
  const ok = (name: 'stock' | 'khata' | 'suppliers' | 'services' | 'sales' | 'product') => canRoute(me, { name })
  const p = search(all.p.filter((x) => x.active), q, productFields).slice(0, 8)
  const c = ok('khata') ? search(all.c, q, customerFields).slice(0, 8) : []
  const s = ok('suppliers') ? search(all.s, q, (x) => [x.name, x.mobile, x.contact]).slice(0, 4) : []
  const j = ok('services') ? search(all.j, q, (x) => [x.applicant, x.jobNo, x.mobile, x.applicationNo]).slice(0, 5) : []
  const b = ok('sales') && /\d/.test(q) ? all.b.filter((x) => x.invoiceNo!.toLowerCase().includes(q.toLowerCase())).slice(0, 5) : []
  const H = ({ t, n }: { t: string; n: number }) => (n ? <h2 className="font-heading text-xl font-bold">{t}</h2> : null)
  return (
    <>
      <H t="ग्राहक" n={c.length} />{c.map((x) => <Row key={x.uuid} icon={<Pic src={x.photo} alt={x.name} className="size-12" />} title={x.name} sub={[x.village, x.mobile].filter(Boolean).join(' · ')} right={rupees(Math.abs(x.balancePaise))} rightSub={x.balancePaise < 0 ? 'जमा' : 'बाकी'} tone={x.balancePaise > 0 ? 'bad' : 'good'} onClick={() => go({ name: 'customer', id: x.uuid })} />)}
      <H t="सामान" n={p.length} />{p.map((x) => <Row key={x.uuid} icon={<Pic src={x.image ?? x.familyPhoto} alt={x.nameHi} className="size-12" />} title={x.nameHi} sub={`${qtyLabel(x, x.stock)} बचा`} right={rupees(x.offerPaise ?? x.pricePaise)} rightSub={priceUnit(x)} onClick={ok('product') ? () => go({ name: 'product', id: x.uuid }) : undefined} />)}
      <H t="ऑनलाइन काम" n={j.length} />{j.map((x) => <Row key={x.uuid} title={x.applicant} sub={`${x.service} · ${x.jobNo ?? ''}`} right={<span className="text-base">{JOB_STATUS[x.status]}</span>} onClick={() => go({ name: 'job', id: x.uuid })} />)}
      <H t="बिल" n={b.length} />{b.map((x) => <Row key={x.uuid} title={x.invoiceNo} right={rupees(x.totalPaise)} onClick={() => go({ name: 'sales', id: x.uuid })} />)}
      <H t="सप्लायर" n={s.length} />{s.map((x) => <Row key={x.uuid} title={x.name} right={rupees(Math.abs(x.balancePaise))} onClick={() => go({ name: 'suppliers', id: x.uuid })} />)}
      {!p.length && !c.length && !s.length && !j.length && !b.length && <Empty>"{q}" नहीं मिला</Empty>}
    </>
  )
}
export function SearchScreen() {
  const [q, setQ] = useState('')
  return <div><ScreenHeader title="खोजें" back={{ name: 'home' }} /><Page><SearchBox value={q} onChange={setQ} placeholder="ग्राहक, सामान, बिल, काम" />{q.trim() && <Results q={q.trim()} />}</Page></div>
}
