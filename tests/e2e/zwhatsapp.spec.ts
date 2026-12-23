import { expect, test } from '@playwright/test'

test('the WhatsApp sign beside a customer opens the chat with the goods taken on credit', async ({ page, context }) => {
  await context.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ body: 'ok' })) // nothing leaves this computer
  await page.goto('/signup')
  for (const [k, v] of [['दुकान का नाम', 'संदेश स्टोर'], ['आपका नाम', 'सीमा'], ['ईमेल', 'wa@test.in'], [/नया पासवर्ड/, 'seemaPass1'], ['पासवर्ड फिर से डालें', 'seemaPass1']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  await page.evaluate(async () => {
    const p = (await (await fetch('/api/pull')).json()).products.find((x: { nameHi: string }) => x.nameHi === 'आटा')
    const [a, b, none] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
    const c = (id: string, type: string, payload: object) => ({ id, type, payload, at: Date.now(), device: null })
    const bill = (customerUuid: string) => c(crypto.randomUUID(), 'sale.create', { lines: [{ productUuid: p.uuid, name: 'आटा', qtyBase: 2000, qtyLabel: '2 किलो', unitPricePaise: p.pricePaise }], payments: [], customerUuid })
    const r = await (await fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commands: [
      c(crypto.randomUUID(), 'stock.adjust', { productUuid: p.uuid, change: 9000, reason: 'correction' }),
      c(a, 'customer.save', { name: 'रमेश', mobile: '9000000001' }), c(b, 'customer.save', { name: 'गीता' }), c(none, 'customer.save', { name: 'खाली', mobile: '9000000002' }), bill(a), bill(b),
      c(crypto.randomUUID(), 'cash.open', { openingPaise: 0 }), c(crypto.randomUUID(), 'credit.collect', { customerUuid: a, tender: { method: 'cash', paise: 2600 } })] }) })).json()
    if (r.results.some((x: { ok: boolean }) => !x.ok)) throw new Error(JSON.stringify(r))
  })
  await page.reload()
  await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'खाते' }).click()
  const sign = (n: string) => page.getByRole('button', { name: `${n} को WhatsApp पर उधार का हिसाब भेजें` })
  await expect(sign('रमेश')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/wa.png` })
  const [chat] = await Promise.all([context.waitForEvent('page'), sign('रमेश').click()])
  await chat.waitForURL(/9000000001/)
  const url = new URL(chat.url())
  expect(url.origin + url.pathname).toBe('https://wa.me/919000000001')
  const text = url.searchParams.get('text')!
  expect(text).toContain('• आटा 2 किलो')
  expect(text).not.toMatch(/38|76/) // neither the rate nor the bill
  expect(text).toContain('जमा किए: *₹26*')
  expect(text).toContain('कुल बाकी उधार: *₹50*')
  await chat.close()
  await sign('खाली').click()
  await expect(page.getByText('खाली का कोई उधार या जमा नहीं है')).toBeVisible()
  await sign('गीता').click()
  await expect(page.getByRole('dialog', { name: 'पहले मोबाइल नंबर डालें' })).toBeVisible()
})
