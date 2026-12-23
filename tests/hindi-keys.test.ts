import { expect, test } from 'vitest'
import { erase, insert, LETTERS, MATRAS, matraFace, takesMatra, VOWELS } from '@/lib/hindi-keys'

const write = (...keys: string[]) => keys.reduce((v, k) => { const r = k === '<' ? erase({ value: v, from: v.length, to: v.length }) : insert({ value: v, from: v.length, to: v.length }, k); return r.value }, '')

test('everyday shop words can be written with the keys that are there', () => {
  const keys = [...new Set([...LETTERS, ...MATRAS, ...VOWELS, ' '])].sort((a, b) => b.length - a.length)
  for (const word of ['चीनी', 'आटा', 'हल्दी पाउडर', 'मिर्च', 'सरसों का तेल', 'महिपाल', 'गाँव', 'साड़ी', 'ज़रूरी', 'प्रकार', 'ग्राम', 'ज्ञान', 'क्षेत्र', 'श्रीमान', 'कृष्णा', 'ऑनलाइन', 'कॉफी', 'दुःख', 'पढ़ाई', 'रजनीगंधा']) {
    let left = word.normalize('NFC')
    while (left) { const k = keys.find((x) => left.startsWith(x)); expect(k, `${word}: ${left}`).toBeTruthy(); left = left.slice(k!.length) }
  }
  expect(LETTERS.length).toBe(40)
  expect([MATRAS.length, VOWELS.length]).toEqual([16, 16])
})
test('signs are offered on the letter just written, whole vowels elsewhere', () => {
  expect([takesMatra(''), takesMatra('क'), takesMatra('की'), takesMatra('साड़'), takesMatra('क्'), takesMatra('क ')]).toEqual([false, true, false, true, false, false])
  expect([matraFace('चक', 'ी'), matraFace('साड़', 'ी')]).toEqual(['की', 'ड़ी'])
})
test('rubbing out goes back one sign at a time, writing goes in at the cursor and respects the limit', () => {
  expect([write('क', 'ी', '<'), write('क', 'ी', '<', '<'), write('<')]).toEqual(['क', '', ''])
  expect(insert({ value: 'आटा', from: 0, to: 0 }, 'ब')).toEqual({ value: 'बआटा', at: 1 })
  expect(insert({ value: 'आटा', from: 0, to: 3 }, 'ब')).toEqual({ value: 'ब', at: 1 })
  expect(erase({ value: 'आटा दाल', from: 3, to: 7 })).toEqual({ value: 'आटा', at: 3 })
  expect(insert({ value: 'आटा', from: 3, to: 3 }, 'क', 3)).toEqual({ value: 'आटा', at: 3 })
})
