import { expect, test } from 'vitest'
import { dueMessage } from '@/lib/due-message'

test('the reminder names the person, the shop and the amount, and the UPI only when there is one', () => {
  const m = dueMessage({ name: 'महिपाल', shop: 'आर्यन स्टोर', due: 20000, upi: 'dukaan@upi' })
  for (const x of ['आदरणीय महिपाल जी', '*₹200*', 'UPI से भुगतान: dukaan@upi']) expect(m).toContain(x)
  expect(m.endsWith('*आर्यन स्टोर*')).toBe(true)
  expect(dueMessage({ name: 'महिपाल', shop: 'आर्यन स्टोर', due: 20000 })).not.toContain('UPI')
})
