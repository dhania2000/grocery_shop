import { expect, test, type Page } from '@playwright/test'

const shot = (page: Page, name: string) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }) : null)
const tap = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first().click()
const keys = async (page: Page, n: string) => { for (const k of n) await page.getByRole('button', { name: k, exact: true }).click() }
const summary = (page: Page) => page.evaluate(async () => (await fetch('/api/pull')).json()) as Promise<any>

test('a day in the shop: set up, add an item, bill, lose the internet, bill again, come back', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(m.text())) errors.push(m.text()) })

  await page.goto('/')
  await expect(page).toHaveURL(/login/)
  await shot(page, '00-login')
  await page.getByRole('link', { name: 'नया खाता बनाएँ' }).click()
  await expect(page).toHaveURL(/signup/)
  // The phone's own camera app and the gallery are two separate choices.
  await expect(page.getByLabel('कैमरे से फोटो')).toHaveAttribute('capture', 'user')
  const [gallery] = await Promise.all([page.waitForEvent('filechooser'), tap(page, 'गैलरी')])
  await gallery.setFiles({ name: 'main.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
  await expect(page.getByAltText('चुनी हुई फोटो')).toBeVisible()
  for (const [k, v] of [['दुकान का नाम', 'सुनीता किराना'], ['आपका नाम', 'सुनीता'], ['ईमेल', 'u9876543210@test.in'], [/नया पासवर्ड/, 'dukaanPass1'], ['पासवर्ड फिर से डालें', 'galatPass1']] as const) await page.getByLabel(k).fill(v)
  await shot(page, '00-signup')
  await tap(page, 'खाता बनाएँ')
  await expect(page.getByText('दोनों पासवर्ड एक जैसे नहीं हैं')).toBeVisible()
  await expect(page.getByLabel('दुकान का नाम')).toHaveValue('सुनीता किराना') // a mistake does not empty the form
  await page.getByLabel('पासवर्ड फिर से डालें').fill('dukaanPass1')
  await tap(page, 'खाता बनाएँ')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'सुनीता किराना' })).toBeVisible()
  await expect(page.locator('header img')).toHaveAttribute('src', /^\/api\/files\/\d+$/)
  await shot(page, '01-home')

  // A new item
  await tap(page, 'नया सामान जोड़ें')
  await tap(page, 'एक ही पन्ने पर सब भरें')
  await page.getByLabel('सामान का नाम', { exact: true }).fill('देसी घी')
  await page.getByLabel(/बेचने का भाव/).fill('600')
  await page.getByLabel(/खरीद भाव/).fill('500')
  await page.getByLabel(/अभी कितना है/).fill('10')
  await shot(page, '02-item')
  await tap(page, 'सेव करें')
  await expect(page.getByRole('heading', { name: 'दुकान का माल' })).toBeVisible()
  await page.getByPlaceholder('सामान खोजें').fill('desi ghi')
  await expect(page.getByRole('button', { name: /देसी घी/ })).toBeVisible()

  const sell = async () => {
    await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'होम' }).click()
    await page.getByRole('button', { name: /^सामान बेचें/ }).click()
    await page.getByPlaceholder(/सामान/).fill('देसी घी')
    await page.getByRole('button', { name: /देसी घी/ }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: /जोड़ें/ }).last().click()
    // The mic stands out of the bar and must not cover the bill's total.
    const [bill, mic] = await Promise.all([page.getByRole('button', { name: /बिल देखें/ }).boundingBox(), page.locator('nav button[aria-label="बोलकर काम करें"] > span').first().boundingBox()])
    expect(bill!.y + bill!.height).toBeLessThanOrEqual(mic!.y - 4)
    await shot(page, '02-bill-bar')
    await tap(page, /बिल देखें/)
    await tap(page, 'पैसे लें')
    await shot(page, '03-pay')
    await page.getByRole('dialog').getByRole('button', { name: 'पैसे मिल गए' }).click()
    await expect(page.getByRole('dialog', { name: 'बिल बन गया' })).toBeVisible()
    await shot(page, '04-receipt')
    await tap(page, 'अगला ग्राहक')
  }
  await sell()
  await expect.poll(async () => (await summary(page)).sales.length).toBe(1)
  // Wait until the phone keeps the app's own files.
  await expect.poll(() => page.evaluate(async () => !!(await caches.match('/', { cacheName: 'ad-page' })))).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  await sell()
  await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'खाते' }).click()
  await tap(page, /नया ग्राहक जोड़ें/)
  await page.getByRole('dialog').getByLabel('नाम', { exact: true }).fill('रमेश')
  await tap(page, 'सेव करें')
  await tap(page, 'उधार लिखें')
  await keys(page, '250')
  await tap(page, /₹250 उधार लिखें/)
  await expect(page.getByText('कुल बाकी')).toBeVisible()
  await expect(page.getByText('₹250').first()).toBeVisible()
  await shot(page, '05-customer-offline')

  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => { const s = await summary(page); return [s.sales.length, s.customers.length, s.customers[0]?.balancePaise, s.products.find((p: any) => p.nameHi === 'देसी घी').stock] }, { timeout: 20000 }).toEqual([2, 1, 25000, 8])
  await page.reload()
  await expect(page.getByText('₹1,200').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('every screen opens on a phone without an error or sideways scroll', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('/login')
  await page.getByLabel('ईमेल').fill('u9876543210@test.in')
  await page.getByLabel('पासवर्ड', { exact: true }).fill('dukaanPass1')
  await tap(page, 'लॉगिन करें')
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  const more = () => page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'सारे काम' }).click()
  await more()
  const names = await page.locator('main button span.text-xl').allTextContents()
  expect(names.length).toBeGreaterThan(16)
  for (const [i, n] of names.entries()) {
    await more()
    await page.locator('main button', { has: page.getByText(n, { exact: true }) }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.getByLabel('खुल रहा है')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), n).toBeLessThanOrEqual(0)
    const small = await page.evaluate(() => [...document.querySelectorAll('main button, nav button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44 }).map((b) => b.textContent))
    expect(small, `${n}: touch size`).toEqual([])
    await shot(page, `s${String(i).padStart(2, '0')}`)
  }
  for (const s of ['दुकान की जानकारी', 'रसीद', 'हिसाब के नियम', 'दिखावट', 'PIN और पासवर्ड', 'बैकअप', 'पुराने फ़ोन का हिसाब चढ़ाएँ', 'ऐप का शॉर्टकट लगाएँ', 'बाहर निकलें']) {
    await more()
    await page.locator('main button', { has: page.getByText('सेटिंग', { exact: true }) }).click()
    await page.getByRole('button', { name: new RegExp(`^${s}`) }).click()
    await expect(page.getByRole('heading', { name: s, level: 1 })).toBeVisible()
    await expect(page.locator('main input, main button, main p').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await shot(page, `set-${s.slice(0, 6)}`)
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'बोलकर काम करें' }).first()).toBeVisible()
  await expect(page.getByText('₹1,200').first()).toBeVisible()
  await shot(page, 'desktop')
  expect(errors).toEqual([])
})
