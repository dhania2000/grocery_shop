import { expect, test, type Page } from '@playwright/test'

const shot = (page: Page, name: string) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : null)

test('calculator: tap items, the total adds itself, and it becomes a bill', async ({ page }) => {
  await page.goto('/signup')
  for (const [k, v] of [['दुकान का नाम', 'गणित स्टोर'], ['आपका नाम', 'गीता'], ['ईमेल', 'calc@test.in'], [/नया पासवर्ड/, 'geetaPass1'], ['पासवर्ड फिर से डालें', 'geetaPass1']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await page.getByRole('button', { name: /^नया सामान जोड़ें/ }).click()
  await page.getByRole('button', { name: 'एक ही पन्ने पर सब भरें' }).click()
  await page.getByLabel('सामान का नाम', { exact: true }).fill('देसी घी')
  await page.getByLabel(/बेचने का भाव/).fill('600')
  await page.getByLabel(/खरीद भाव/).fill('500')
  await page.getByLabel(/अभी कितना है/).fill('3')
  await page.getByRole('button', { name: 'सेव करें' }).click()
  await expect(page.getByRole('heading', { name: 'दुकान का माल' })).toBeVisible()

  // The photo changes from the home screen: gallery first, then the page is opened again to see that it stayed.
  const home = () => page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'होम' }).click()
  await home()
  await page.getByRole('button', { name: 'अपनी फोटो लगाएँ' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'कैमरा' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'सेव करें' })).toBeDisabled()
  const photo = async () => {
    const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('dialog').getByRole('button', { name: 'गैलरी' }).click()])
    await f.setFiles({ name: 'main.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
    await page.getByRole('button', { name: 'सेव करें' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await photo()
  const first = await page.locator('header img').getAttribute('src')
  await page.getByRole('button', { name: 'अपनी फोटो बदलें' }).click()
  await expect(page.getByAltText('अभी की फोटो')).toBeVisible()
  await shot(page, 'p1-photo')
  await photo()
  await page.reload()
  await expect(page.locator('header img')).toHaveAttribute('src', /files/)
  expect(await page.locator('header img').getAttribute('src')).not.toBe(first)

  // Nothing but the new item is in stock; give the shop some flour too.
  await page.getByRole('button', { name: /^दुकान का माल/ }).click()
  await page.evaluate(async () => {
    const p = (await (await fetch('/api/pull')).json()).products.find((x: { nameHi: string }) => x.nameHi === 'आटा')
    const r = await (await fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commands: [{ id: crypto.randomUUID(), type: 'stock.adjust', payload: { productUuid: p.uuid, change: 1100, reason: 'correction' }, at: Date.now(), device: null }] }) })).json()
    if (!r.results?.[0]?.ok) throw new Error(JSON.stringify(r))
  })
  await page.reload()
  await expect(page.getByPlaceholder('ग्राहक या सामान खोजें')).toBeVisible()
  // The calculator is inside selling only; the bar at the bottom has the mic where the accounts were.
  await expect(page.getByRole('button', { name: /^कैलकुलेटर/ })).toHaveCount(0)
  expect(await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('listitem').allInnerTexts()).toEqual(['होम', 'खाते', 'बोलें', 'ऑनलाइन काम', 'सारे काम'])
  await shot(page, 'p2-home')
  await page.getByRole('button', { name: /^सामान बेचें/ }).click()
  await page.getByRole('button', { name: /^कैलकुलेटर/ }).click()
  const box = page.getByRole('dialog').last()
  const total = page.getByTestId('calc-total')
  const items = box.getByRole('button', { name: / जोड़ें$/ })
  await expect(items).toHaveCount(11) // ten that came with the shop, none in stock, and the new one
  await expect(box.getByRole('button', { name: 'चीनी जोड़ें' })).toBeDisabled() // none left: a bill for it would be refused
  await expect(items.nth(2)).toBeDisabled() // what is in stock comes first
  const ghee = box.getByRole('button', { name: 'देसी घी जोड़ें' })
  await ghee.click()
  await expect(total).toHaveText('₹600')
  await ghee.click()
  await expect(total).toHaveText('₹1,200')
  await ghee.click()
  await expect(ghee).toBeDisabled() // all three are on the bill
  await box.getByRole('button', { name: 'देसी घी कम करें' }).click()
  await box.getByRole('button', { name: 'देसी घी कम करें' }).click()
  await expect(total).toHaveText('₹600')
  await box.getByRole('button', { name: 'आटा जोड़ें' }).click()
  await box.getByRole('button', { name: 'आटा बढ़ाएँ' }).click() // 1.1 kg is all there is, at 38 = 41.80
  await expect(box.getByRole('button', { name: /आटा की मात्रा बदलें, 1.1 किलो/ })).toContainText('₹41.8')
  await box.getByRole('button', { name: /आटा की मात्रा बदलें/ }).click()
  await page.getByRole('dialog').last().getByLabel('मात्रा (ग्राम)').fill('500')
  await page.getByRole('dialog').last().getByRole('button', { name: /ठीक है/ }).click()
  await expect(box.getByRole('button', { name: /आटा की मात्रा बदलें, 500 ग्राम/ })).toContainText('₹19')
  await shot(page, 'c1-items')
  const before = Number((await total.innerText()).replace(/[^\d.]/g, ''))

  await box.getByRole('tab', { name: 'अंक दबाएँ' }).click()
  for (const k of ['5', '0', 'जोड़ें', '2', '0', 'गुणा', '3']) await box.getByRole('button', { name: k, exact: true }).click()
  await expect(page.getByTestId('calc-result')).toHaveText('= ₹110')
  await shot(page, 'c2-keys')
  await box.getByRole('button', { name: '₹110 बिल में जोड़ें' }).click()
  await expect(total).toHaveText(`₹${(before + 110).toLocaleString('en-IN')}`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  await box.getByRole('button', { name: /^₹.* लें$/ }).click()
  await page.getByRole('button', { name: 'पैसे मिल गए' }).click()
  await expect(page.getByRole('dialog', { name: 'बिल बन गया' })).toBeVisible()
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/api/pull')).json()).sales.map((s: { totalPaise: number }) => s.totalPaise))).toEqual([(before + 110) * 100])
})
