import { expect, test } from '@playwright/test'

// Runs after shop.spec and work.spec, so the first shop is full of data by now.
test.use({ hasTouch: false, viewport: { width: 1200, height: 900 } })

test('a second shop, made on a computer with its camera, starts empty and separate', async ({ page }) => {
  await page.goto('/signup')
  await page.getByRole('button', { name: 'कैमरा' }).click()
  const snap = page.getByRole('button', { name: 'फोटो खींचें' })
  await expect(snap).toBeEnabled()
  await snap.click()
  await expect(page.getByAltText('चुनी हुई फोटो')).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  for (const [k, v] of [['दुकान का नाम', 'कमला स्टोर'], ['आपका नाम', 'कमला'], ['ईमेल', 'u9876543210@test.in'], [/नया पासवर्ड/, 'kamlaPass1'], ['पासवर्ड फिर से डालें', 'kamlaPass1']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await expect(page.getByText(/खाता पहले से है/)).toBeVisible()
  await page.getByLabel('ईमेल').fill('u9811111111@test.in')
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await expect(page.getByRole('heading', { name: 'कमला स्टोर' })).toBeVisible()
  await expect(page.locator('header img')).toHaveAttribute('src', /files/)
  const p = await page.evaluate(async () => (await fetch('/api/pull')).json())
  expect([p.sales.length, p.customers.length, p.expenses.length, p.services.length, p.bankTxns.length, p.cashSessions.length, p.products.length]).toEqual([0, 0, 0, 0, 0, 0, 10])
  expect(p.ref.staff.map((s: { name: string }) => s.name)).toEqual(['कमला'])
  expect(await page.evaluate(async () => (await fetch('/api/backup', { method: 'POST' })).status)).toBe(403)
  expect(await page.evaluate(async () => (await fetch('/api/files/1')).status)).toBe(400)
})
