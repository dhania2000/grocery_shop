import { expect, test, type Page } from '@playwright/test'
import mysql from 'mysql2/promise'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

// An address of its own: the app lets one address open ten accounts an hour, and the other tests use those.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.0.0.9' } })

test('a photo the server lost comes back from the phone that still has it, and then shows on the computer', async ({ page, browser }) => {
  const photo = (p: Page) => p.locator('header img')
  await page.goto('/signup')
  for (const [k, v] of [['दुकान का नाम', 'फोटो स्टोर'], ['आपका नाम', 'दाता'], ['ईमेल', 'photo@test.in'], [/नया पासवर्ड/, 'dataPass12'], ['पासवर्ड फिर से डालें', 'dataPass12']] as const) await page.getByLabel(k).fill(v)
  await page.getByRole('button', { name: 'खाता बनाएँ' }).click()
  await page.getByRole('button', { name: 'अपनी फोटो लगाएँ' }).click()
  const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('dialog').getByRole('button', { name: 'गैलरी' }).click()])
  await f.setFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG })
  await page.getByRole('button', { name: 'सेव करें' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => photo(page).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  const lost = (await photo(page).getAttribute('src'))!

  // The host replaced the app's folder, and the file went with it.
  const db = await mysql.createConnection(`${process.env.TEST_DATABASE_URL!.replace(/\/$/, '')}/ad_test_e2e`)
  await db.query('DELETE FROM attachment_data WHERE attachment_id=?', [lost.split('/').pop()])
  await db.end()

  const pc = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false })).newPage()
  await pc.goto('/login')
  await pc.getByLabel(/ईमेल/).fill('photo@test.in')
  await pc.getByLabel('पासवर्ड', { exact: true }).fill('dataPass12')
  await pc.getByRole('button', { name: 'लॉगिन करें' }).click()
  await expect(pc.getByRole('button', { name: 'अपनी फोटो बदलें' })).toBeVisible()
  await expect(photo(pc)).toHaveCount(0) // only the first letter: this is what the shopkeeper saw

  await page.goto('/')
  await expect(photo(page)).toHaveAttribute('src', /files/)
  await expect.poll(() => photo(page).getAttribute('src')).not.toBe(lost)
  await pc.reload()
  await expect.poll(() => photo(pc).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await pc.context().close()
})
