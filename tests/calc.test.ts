import { expect, test } from 'vitest'
import { calcPaise, pressKey } from '@/lib/calc'

const type = (keys: string) => [...keys].reduce(pressKey, '')

test('the keypad works out sums the way a calculator does', () => {
  for (const [keys, paise] of [['50+20×3', 11000], ['100÷4', 2500], ['10−2−3', 500], ['0.1+0.2', 30], ['12.50×2', 2500], ['100÷3', 3333], ['5−8', -300], ['50+', 5000], ['2×3÷4×2', 300]] as const) expect(calcPaise(type(keys)), keys).toBe(paise)
  for (const keys of ['', '+', '5÷0', '0÷0']) expect(calcPaise(type(keys)), keys).toBeNull()
})

test('a wrong key never spoils the sum', () => {
  expect(type('5+×3')).toBe('5×3')
  expect(type('1..5.2')).toBe('1.52')
  expect(type('007')).toBe('7')
  expect(type('.5')).toBe('0.5')
  expect(type('12⌫3')).toBe('13')
  expect(type('12C')).toBe('')
  expect(calcPaise(type('9'.repeat(60)))).toBeNull()
})
