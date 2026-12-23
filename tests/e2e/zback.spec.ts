import { expect, test } from '@playwright/test'

test("the phone's back button goes back one screen without loading the page again", async ({ page, context }) => {
  await page.goto('/signup')
  for (const [k, v] of [['दुकान का नाम', 'वापसी स्टोर'], ['आपका नाम', 'वीणा'], ['ईमेल', 'back@test.in'], [/नया पासवर्ड/, 'veenaPass1'], ['पासवर्ड फिर से डालें', 'veenaPass1']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await expect(page.getByText('आज की बिक्री')).toBeVisible()
  await expect.poll(() => page.evaluate(async () => !!(await caches.match('/', { cacheName: 'ad-page' })))).toBe(true)

  const menu = (n: string) => page.getByRole('navigation', { name: 'मुख्य मेनू' }).getByRole('button', { name: n }).click()
  const title = (n: string) => expect(page.getByRole('heading', { name: n, level: 1 })).toBeVisible()
  const back = () => page.evaluate(() => history.back())
  // The mark lives only as long as the page: a reload would lose it.
  const same = () => page.evaluate(() => (window as unknown as { mark?: number }).mark)
  // Opened from the icon, and from one of the icon's shortcuts.
  for (const [url, offline] of [['/', false], ['/', true], ['/?go=today', false]] as const) {
    await page.goto(url)
    await expect(page.getByRole('navigation', { name: 'मुख्य मेनू' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => { (window as unknown as { mark?: number }).mark = 1 })
    await context.setOffline(offline)
    if (url !== '/') { await back(); await expect(page.getByText('आज की बिक्री')).toBeVisible() }
    await page.getByRole('button', { name: /^दुकान का माल/ }).click()
    await title('दुकान का माल')
    await page.getByRole('button', { name: 'फोटो वाली लाइब्रेरी' }).click()
    await title('सामान की लाइब्रेरी')
    await page.locator('main').getByRole('button', { name: /^चीनी Sugar/ }).click()
    await title('चीनी')
    await back(); await title('सामान की लाइब्रेरी')
    await back(); await title('दुकान का माल')
    await menu('सारे काम')
    await page.locator('main').getByRole('button', { name: /^सामान बेचें/ }).click()
    await page.getByRole('button', { name: 'बिना सूची का' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await back(); await expect(page.getByRole('dialog')).toHaveCount(0) // an open sheet closes first
    await back(); await title('सारे काम')
    await back(); await title('दुकान का माल')
    await back(); await expect(page.getByText('आज की बिक्री')).toBeVisible()
    await page.waitForTimeout(500)
    expect(await same(), `${url} offline=${offline}`).toBe(1)
    await context.setOffline(false)
  }
  // Until its scripts arrive the page says that it is opening.
  expect(await (await page.request.get('/')).text()).toContain('खुल रही है')
})
