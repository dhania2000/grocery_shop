/** What the app's own keyboard shows and how it edits text. Letters with a dot are written as letter + dot (ड़), as phones do after normalising. */
export const MATRAS = ['ा', 'ि', 'ी', 'ु', 'ू', 'े', 'ै', 'ो', 'ौ', 'ं', 'ँ', '्', '्र', 'ृ', 'ॉ', '़']
export const VOWELS = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ए', 'ऐ', 'ओ', 'औ', 'ं', 'ँ', 'ः', 'ऋ', 'ऑ', '।']
export const LETTERS = [
  'क', 'ख', 'ग', 'घ', 'च', 'छ', 'ज', 'झ', 'ट', 'ठ', 'ड', 'ढ', 'ण', 'ड़', 'ढ़', 'त', 'थ', 'द', 'ध', 'न', 'प', 'फ', 'ब', 'भ',
  'म', 'य', 'र', 'ल', 'व', 'श', 'ष', 'स', 'ह', 'क्ष', 'त्र', 'ज्ञ', 'श्र', 'ज़', 'फ़', 'र्',
]
export const LATIN = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']
export const SIGNS = ['1234567890', '₹%&@#/-+=', '.,?!:;()\'"']

const CONSONANT = /[क-ह\u0958-\u095F]़?$/
/** After a consonant the signs that go on it are wanted, otherwise whole vowels. */
export const takesMatra = (before: string) => CONSONANT.test(before)
/** On the key the sign is shown on the letter just written, so nobody has to know the bare signs: क → का कि की. */
export const matraFace = (before: string, m: string) => (before.match(/[क-ह\u0958-\u095F]़?$/)?.[0] ?? '') + m

export type Edit = { value: string; from: number; to: number }
export function insert({ value, from, to }: Edit, text: string, max = -1): { value: string; at: number } {
  const next = value.slice(0, from) + text + value.slice(to)
  if (max >= 0 && next.length > max) return { value, at: from }
  return { value: next, at: from + text.length }
}
/** One sign or letter at a time: "की" → "क" → "". A conjunct key (क्ष) goes back step by step too. */
export function erase({ value, from, to }: Edit): { value: string; at: number } {
  if (from !== to) return { value: value.slice(0, from) + value.slice(to), at: from }
  const last = [...value.slice(0, from)].pop()
  if (!last) return { value, at: from }
  return { value: value.slice(0, from - last.length) + value.slice(from), at: from - last.length }
}
