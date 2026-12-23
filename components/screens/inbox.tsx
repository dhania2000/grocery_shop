'use client'

import { useState } from 'react'
import { timeHi } from '@/lib/money'
import { discardFailed, post, retryFailed, sync, useShop, useSync } from '@/lib/sync'
import { Card, Confirm, Empty, More, Note, Page, Row, useRun } from '../kit'
import { useMe } from '../me'
import { canRoute } from '@/lib/permissions'
import { useNav, type Route } from '../nav'
import { BigButton, ScreenHeader } from '../shared'

const TO: Record<string, Route> = { low_stock: { name: 'stock' }, expiry: { name: 'stock' }, credit_due: { name: 'khata' }, supplier_due: { name: 'suppliers' }, service_followup: { name: 'services' }, settlement_pending: { name: 'banking' }, wallet_low: { name: 'accounts' }, cash_difference: { name: 'galla' }, backup: { name: 'settings' } }
export function NoticesScreen() {
  const shop = useShop()
  const { go } = useNav()
  const { me } = useMe()
  const [busy, run] = useRun()
  const list = shop?.notifications ?? []
  const fresh = list.filter((n) => !n.isRead).map((n) => n.id)
  return (
    <div>
      <ScreenHeader title="सूचनाएँ" back={{ name: 'home' }} />
      <Page>
        {fresh.length > 0 && <BigButton variant="outline" disabled={busy} onClick={() => void run(() => post('notification.read', { ids: fresh }))}>सब देख लिया</BigButton>}
        {list.map((n) => { const to = TO[n.kind]; return <Row key={n.id} title={<>{!n.isRead && <span className="mr-2 inline-block size-3 rounded-full bg-destructive" aria-label="नई" />}{n.title}</>} sub={<>{n.body}<span className="block text-sm">{timeHi(n.at)}</span></>} onClick={to && me && canRoute(me, to) ? () => go(to) : undefined} /> })}
        {shop && !list.length && <Empty>कोई सूचना नहीं</Empty>}
      </Page>
    </div>
  )
}

const WORK: Record<string, string> = { 'sale.create': 'बिल', 'credit.add': 'उधार', 'credit.collect': 'पैसे मिले', 'customer.save': 'ग्राहक', 'product.save': 'सामान', 'expense.create': 'खर्च', 'job.create': 'ऑनलाइन काम', 'job.status': 'काम की स्थिति', 'job.collect': 'काम के पैसे', 'banking.create': 'बैंक लेन-देन', 'supplier.save': 'सप्लायर', 'supplier.pay': 'सप्लायर को पैसे', 'purchase.create': 'माल खरीद' }
export function SyncScreen() {
  const s = useSync()
  const [drop, setDrop] = useState<number | null>(null)
  const [busy, run] = useRun()
  const failed = s.box.filter((o) => o.state === 'failed')
  const waiting = s.box.filter((o) => o.state === 'pending')
  return (
    <div>
      <ScreenHeader title="भेजना बाकी" back={{ name: 'home' }} />
      <Page>
        <Card>
          <p className="text-lg">{s.state === 'offline' ? 'इंटरनेट नहीं है। सारा काम इस फ़ोन में सुरक्षित है, इंटरनेट आते ही अपने-आप जाएगा।' : s.state === 'login' ? 'लॉगिन का समय खत्म हो गया।' : s.box.length ? 'यह काम सर्वर पर भेजना बाकी है।' : 'सब कुछ सर्वर पर पहुँच गया है।'}</p>
          {s.last && <p className="text-muted-foreground">पिछली बार: {timeHi(s.last)}</p>}
          {s.state === 'login' ? <BigButton onClick={() => { window.location.href = '/login' }}>लॉगिन करें</BigButton> : <BigButton disabled={busy || s.state === 'busy'} onClick={() => void run(sync)}>अभी भेजें</BigButton>}
        </Card>
        {failed.length > 0 && <Note bad>ये काम सर्वर ने नहीं लिए। कारण ठीक करके दोबारा भेजें।</Note>}
        {failed.map((o) => <Card key={o.seq} title={WORK[o.type] ?? o.type}><p>{timeHi(o.at)}</p><p className="font-semibold text-destructive">{o.error}</p><div className="grid grid-cols-2 gap-3"><BigButton disabled={busy} onClick={() => void run(() => retryFailed(o.seq!))}>दोबारा भेजें</BigButton><BigButton variant="danger" onClick={() => setDrop(o.seq!)}>हटाएँ</BigButton></div></Card>)}
        <More list={waiting}>{(o) => <Row key={o.seq} title={WORK[o.type] ?? o.type} sub={timeHi(o.at)} right={<span className="text-base">बाकी</span>} />}</More>
      </Page>
      <Confirm open={drop !== null} onClose={() => setDrop(null)} title="यह काम हटाएँ?" danger yes="हाँ, हटाएँ" onYes={() => discardFailed(drop!)}><p className="text-lg">यह हिसाब में कभी नहीं जुड़ेगा। ज़रूरत हो तो हटाने के बाद दोबारा लिखें।</p></Confirm>
    </div>
  )
}
