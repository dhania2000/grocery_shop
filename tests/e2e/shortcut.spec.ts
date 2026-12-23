import { expect, test, type Page } from '@playwright/test'

// Runs after shop.spec, which makes this account.
const shot = (page: Page, name: string) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : null)
const add = (page: Page) => page.getByRole('button', { name: /^ऐप का शॉर्टकट लगाएँ/ })
/** Stands in for the browser's own offer, which an automated browser does not make. */
const offer = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { asked: number }
  w.asked = 0
  window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { w.asked++ }, userChoice: Promise.resolve({ outcome: 'accepted' }) }))
})

test('the app goes on the screen in one tap, or shows how, and its icon opens a job directly', async ({ page, request }) => {
  await page.goto('/login')
  await page.waitForLoadState('networkidle')
  await add(page).click()
  await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeVisible() // no offer: the steps
  await shot(page, 'i1-steps')
  await page.keyboard.press('Escape')
  await offer(page)
  await add(page).click()
  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByLabel('ईमेल').fill('u9876543210@test.in')
  await page.getByLabel('पासवर्ड', { exact: true }).fill('dukaanPass1')
  await page.getByRole('button', { name: 'लॉगिन करें' }).click()
  await expect(page.getByPlaceholder('ग्राहक या सामान खोजें')).toBeVisible()
  await expect(add(page)).toBeVisible()
  await shot(page, 'i2-home')
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(add(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  await expect(add(page)).toHaveCount(0) // stays gone
  await offer(page) // the app was removed from the phone: the browser offers again
  await expect(add(page)).toBeVisible()
  await page.getByRole('button', { name: 'शॉर्टकट की याद हटाएँ' }).click()
  await expect(add(page)).toHaveCount(0)

  const m = await (await request.get('/manifest.webmanifest')).json()
  expect(m.shortcuts).toHaveLength(4)
  for (const i of m.icons) expect((await request.get(i.src)).headers()['content-type'], i.src).toBe('image/png')
  const titles: string[] = []
  for (const s of m.shortcuts) {
    expect((await request.get(s.icons[0].src)).headers()['content-type']).toBe('image/png')
    await page.goto(s.url)
    await expect(page.getByRole('navigation', { name: 'मुख्य मेनू' })).toBeVisible()
    await expect(page.getByText('आज की बिक्री', { exact: true }).and(page.locator('button span'))).toHaveCount(0)
    titles.push(await page.getByRole('heading', { level: 1 }).innerText())
    expect(new URL(page.url()).search).toBe('')
    await page.goBack()
    await expect(page.getByPlaceholder('ग्राहक या सामान खोजें')).toBeVisible()
  }
  expect(new Set(titles).size, titles.join()).toBeGreaterThanOrEqual(3)
  await page.goto('/?go=kuch-bhi')
  await expect(page.getByPlaceholder('ग्राहक या सामान खोजें')).toBeVisible()
})
