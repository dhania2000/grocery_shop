import type { Product } from './db'

const NUMBER_WORDS: Record<string, number> = {
  पाव: 0.25, आधा: 0.5, आधी: 0.5, डेढ़: 1.5, ढाई: 2.5,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  बारह: 12, पंद्रह: 15, बीस: 20, पच्चीस: 25, तीस: 30, चालीस: 40, पचास: 50, सौ: 100,
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, das: 10, bees: 20, pachas: 50, aadha: 0.5,
}

export type VoiceIntent =
  | { kind: 'add'; matches: Product[]; amountPaise?: number; qtyBase?: number; spoken: string }
  | { kind: 'total' }
  | { kind: 'unknown'; spoken: string }

/** Parses commands like "दो किलो चीनी जोड़ो", "बीस रुपये का तेल", "पांच बिस्कुट", "कुल बिल बताओ". */
export function parseVoice(text: string, products: Product[]): VoiceIntent {
  const spoken = text.trim().toLowerCase()
  if (/कुल|टोटल|total/.test(spoken)) return { kind: 'total' }

  const words = spoken.replace(/[।,.?]/g, ' ').split(/\s+/).filter(Boolean)
  let num: number | undefined
  for (const w of words) {
    const n = Number(w.replace(/[^\d.]/g, ''))
    if (w.match(/\d/) && Number.isFinite(n)) { num = n; break }
    if (NUMBER_WORDS[w] !== undefined) { num = NUMBER_WORDS[w]; break }
  }

  const isRupee = /रुपय|रुपए|रुपये|rupay|rupees|₹/.test(spoken)
  const isGram = /ग्राम|gram/.test(spoken)
  const isLitre = /लीटर|litre|liter/.test(spoken)
  const isMl = /मिली|ml/.test(spoken)

  const matches = products.filter((p) =>
    [p.nameHi, p.nameEn.toLowerCase(), ...p.aliases].some((a) => a && words.some((w) => w.includes(a) || a.includes(w) && w.length > 2)),
  )
  if (matches.length === 0) return { kind: 'unknown', spoken: text }

  if (isRupee && num) return { kind: 'add', matches, amountPaise: Math.round(num * 100), spoken: text }

  const p = matches[0]
  let qtyBase: number | undefined
  if (num !== undefined) {
    if (p.mode === 'packed') qtyBase = Math.max(1, Math.round(num))
    else if (isGram || isMl) qtyBase = num
    else qtyBase = Math.round(num * 1000)
  }
  return { kind: 'add', matches, qtyBase, spoken: text }
}

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

export function getRecognizer(): SpeechRecognitionLike | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Record<string, new () => SpeechRecognitionLike>
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) return null
  const r = new Ctor()
  r.lang = 'hi-IN'
  r.interimResults = false
  r.maxAlternatives = 1
  return r
}

export function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'hi-IN'
  u.rate = 0.95
  window.speechSynthesis.speak(u)
}
