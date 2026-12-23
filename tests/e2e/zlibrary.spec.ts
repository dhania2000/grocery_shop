import { expect, test, type Page } from '@playwright/test'

const shot = (page: Page, name: string) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : null)
const PNG = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }
const main = (page: Page) => page.locator('main')
const card = (page: Page, name: string | RegExp) => main(page).getByRole('button', { name }).first().click()
const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).last().click()
const keys = async (page: Page, n: string) => { for (const k of n) await page.getByRole('button', { name: k, exact: true }).last().click() }
const pull = (page: Page) => page.evaluate(async () => (await fetch('/api/pull')).json()) as Promise<any>
const stock = async (page: Page, name: string) => (await pull(page)).products.find((p: any) => p.nameHi === name)?.stock
const flat = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
/** Buying price, selling price, stock, then save. */
const money = async (page: Page, cost: string, price: string, qty: string) => {
  await keys(page, cost)
  await btn(page, 'आगे')
  await keys(page, price)
  await btn(page, 'आगे')
  await keys(page, qty)
  await btn(page, 'आगे')
  await expect(page.getByRole('heading', { name: 'सब ठीक है? देखकर सेव करें' })).toBeVisible()
}
const library = async (page: Page) => { await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'होम' }).click(); await btn(page, /^सामान की लाइब्रेरी/); await expect(main(page).getByRole('button', { name: /^चीनी Sugar/ })).toBeVisible() }

test('the product library: activate, create, sell by family, repack, offline', async ({ page, context }) => {
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(m.text())) errors.push(m.text()) })
  expect(await (await page.request.get('/api/health')).json()).toMatchObject({ ok: true, library: true })
  await page.goto('/signup')
  for (const [k, v] of [['दुकान का नाम', 'लाइब्रेरी स्टोर'], ['आपका नाम', 'लता'], ['ईमेल', 'lib@test.in'], [/नया पासवर्ड/, 'lataPass12'], ['पासवर्ड फिर से डालें', 'lataPass12']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()

  // The items the shop started with are only placed after a person has looked.
  await library(page)
  await shot(page, 'L1-library')
  await btn(page, /सामान अभी किसी प्रकार में नहीं/)
  await expect(page.getByLabel('चीनी कहाँ रखें')).toBeVisible()
  await shot(page, 'L2-arrange')
  await page.getByLabel('चीनी कहाँ रखें').selectOption({ label: 'चीनी › सफेद चीनी' }).catch(() => page.getByLabel('चीनी कहाँ रखें').selectOption({ label: 'चीनी' }))
  await btn(page, /सामान रखें$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(async () => (await pull(page)).products.find((p: any) => p.nameHi === 'चीनी').groupUuid).toBeTruthy()

  // Parent → type → a size that is in the shared list
  await card(page, /^चीनी Sugar/)
  for (const t of ['सफेद चीनी', 'बारीक चीनी', 'मोटी चीनी', 'पिसी चीनी', 'बूरा']) await expect(main(page).getByRole('button', { name: new RegExp(`${t} `) })).toBeVisible()
  await shot(page, 'L3-parent')
  await card(page, /मोटी चीनी/)
  await expect(page.getByRole('heading', { name: 'मोटी चीनी', level: 1 })).toBeVisible()
  await shot(page, 'L4-type')
  await card(page, /1 किलो/)
  await money(page, '46', '52', '10')
  await expect(page.getByText(/कमाई/)).toContainText('₹6')
  await shot(page, 'L5-confirm')
  await btn(page, 'सेव करें')
  await expect(page.getByRole('heading', { name: 'दुकान में चालू' })).toBeVisible()
  await card(page, /खुला/)
  await money(page, '40', '44', '20')
  await btn(page, 'सेव करें')
  await expect(main(page).getByRole('button', { name: /20 किलो बचा/ })).toBeVisible()
  await expect.poll(async () => [await stock(page, 'मोटी चीनी 1 किलो'), await stock(page, 'मोटी चीनी')]).toEqual([10, 20000])
  await shot(page, 'L6-type-added')

  // Loose sugar into two packets, written down as one repacking
  await card(page, /20 किलो बचा/)
  await btn(page, 'खुले माल के पैकेट बनाएँ')
  await page.getByLabel(/इसमें से कितना लिया/).fill('2')
  await page.getByLabel('क्या बनाया').selectOption({ label: 'मोटी चीनी 1 किलो' })
  await shot(page, 'L7-repack')
  await btn(page, /से 2 .* बनाएँ/)
  await expect.poll(async () => [await stock(page, 'मोटी चीनी 1 किलो'), await stock(page, 'मोटी चीनी')]).toEqual([12, 18000])

  // A brand and size nobody had listed
  await btn(page, 'नया वैरिएंट जोड़ें')
  await btn(page, '+ नया साइज़ / वज़न')
  await btn(page, '500 ग्राम')
  await btn(page, '+ नया ब्रांड')
  await page.getByLabel('ब्रांड का नाम', { exact: true }).fill('मधुर')
  await shot(page, 'L8-variant')
  await btn(page, 'आगे')
  await page.getByLabel('सामान की फोटो गैलरी से').setInputFiles(PNG)
  await expect(main(page).locator('img[src^="/api/files/"]').first()).toBeVisible()
  await btn(page, 'आगे')
  await money(page, '26', '30', '5')
  await btn(page, 'सेव करें')
  await expect.poll(async () => (await pull(page)).products.find((p: any) => p.brand === 'मधुर')).toMatchObject({ netQty: 500, netUnit: 'g', stock: 5, pricePaise: 3000, image: expect.stringMatching(/files/) })

  // One bill: 250 g loose, 20 rupees' worth loose, and one packet
  await page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: 'होम' }).click()
  await page.getByRole('button', { name: /^सामान बेचें/ }).click()
  const family = main(page).getByRole('button', { name: /^चीनी \d तरह का/ })
  await expect(family).toBeVisible()
  await shot(page, 'L9-pos')
  const bill = async (pick: RegExp, then: () => Promise<void>) => {
    await family.click()
    await expect(page.getByRole('dialog', { name: 'चीनी' })).toBeVisible()
    await shot(page, 'L10-choose')
    await page.getByRole('dialog').getByRole('button', { name: pick }).first().click()
    await then()
    await page.getByRole('dialog').last().getByRole('button', { name: /जोड़ें/ }).last().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await bill(/18 किलो बचा/, async () => { await page.getByRole('dialog').last().getByRole('button', { name: /250 ग्राम/ }).first().click() })
  await bill(/मोटी चीनी 1 किलो/, async () => {})
  await btn(page, /बिल देखें/)
  await btn(page, 'पैसे लें')
  await btn(page, 'पैसे मिल गए')
  await expect(page.getByRole('dialog', { name: 'बिल बन गया' })).toBeVisible()
  await expect.poll(async () => [await stock(page, 'मोटी चीनी 1 किलो'), await stock(page, 'मोटी चीनी')]).toEqual([11, 17750])
  await btn(page, 'अगला ग्राहक')

  // Finding by a spoken sentence
  await library(page)
  await page.getByPlaceholder('सामान, ब्रांड या साइज़ खोजें').fill('एक किलो वाला चीनी का पैकेट')
  await expect(main(page).getByRole('button', { name: /मोटी चीनी 1 किलो/ }).first()).toBeVisible()
  await shot(page, 'L11-search')
  await page.getByPlaceholder('सामान, ब्रांड या साइज़ खोजें').fill('')

  // A thing like one already there is shown first; a new one alone; both without internet
  await btn(page, 'नया सामान जोड़ें')
  await btn(page, 'फोटो बाद में')
  await page.getByLabel('सामान का नाम', { exact: true }).fill('मोटी चीनी')
  await expect(page.getByRole('region', { name: 'मिलते-जुलते सामान' })).toBeVisible()
  await shot(page, 'L12-same')
  await page.getByLabel('सामान का नाम', { exact: true }).fill('बांसुरी')
  await btn(page, 'आगे')
  await shot(page, 'L13-place')
  await btn(page, 'अकेला सामान है')
  await btn(page, 'आगे')
  await btn(page, 'आगे')
  await shot(page, 'L14-price')
  await money(page, '80', '120', '3')
  await btn(page, 'सेव करें')
  await expect.poll(() => stock(page, 'बांसुरी')).toBe(3)

  await expect.poll(() => page.evaluate(async () => !!(await caches.match('/', { cacheName: 'ad-page' })))).toBe(true)
  await context.setOffline(true)
  await library(page)
  await card(page, /^चीनी Sugar/)
  await btn(page, 'नया प्रकार जोड़ें')
  await btn(page, 'फोटो बाद में')
  await page.getByLabel('प्रकार का नाम', { exact: true }).fill('मिश्री दाना')
  await btn(page, 'आगे')
  await btn(page, 'तौलकर (किलो)')
  await btn(page, 'आगे')
  await money(page, '70', '90', '4')
  await btn(page, 'सेव करें')
  await expect(page.getByRole('heading', { name: 'मिश्री दाना', level: 1 })).toBeVisible()
  await expect(main(page).getByRole('button', { name: /4 किलो बचा/ })).toBeVisible()
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => { const s = await pull(page); const g = s.groups.find((x: any) => x.nameHi === 'मिश्री दाना'); const p = s.products.find((x: any) => x.nameHi === 'मिश्री दाना'); return !!g && p?.groupUuid === g.uuid && p.stock === 4000 }, { timeout: 20000 }).toBe(true)

  // Every size of screen
  for (const [w, h] of [[360, 740], [820, 1180], [1366, 768]] as const) {
    await page.setViewportSize({ width: w, height: h })
    await library(page)
    expect(await flat(page)).toBeLessThanOrEqual(0)
    await shot(page, `L20-${w}-list`)
    await card(page, /^चीनी Sugar/)
    await expect(page.getByRole('heading', { name: 'चीनी', level: 1 })).toBeVisible()
    expect(await flat(page)).toBeLessThanOrEqual(0)
    expect(await page.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44 }).map((b) => b.textContent))).toEqual([])
    await shot(page, `L21-${w}-parent`)
  }
  expect(errors).toEqual([])
})
