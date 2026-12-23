const OPS = '+−×÷'

/** What the keypad's text becomes after one more key. Keeps it a sum that can always be worked out. */
export function pressKey(text: string, key: string) {
  if (key === 'C') return ''
  if (key === '⌫') return text.slice(0, -1)
  if (text.length >= 40) return text
  const last = text.at(-1) ?? ''
  if (OPS.includes(key)) return !text ? '' : OPS.includes(last) ? text.slice(0, -1) + key : text + key
  const number = text.split(/[+−×÷]/).at(-1)!
  if (key === '.') return number.includes('.') ? text : text + (number ? '.' : '0.')
  if (/\.\d\d\d$/.test(number)) return text
  return number === '0' ? text.slice(0, -1) + key : text + key
}

/** "50+20×3" → 11000 paise. × and ÷ go first. Null when there is nothing to work out, or a division by zero. */
export function calcPaise(text: string) {
  const parts = text.replace(/[+−×÷]$/, '').match(/[\d.]+|[+−×÷]/g)
  if (!parts) return null
  const sums = [Number(parts[0])]
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i + 1])
    if (parts[i] === '+') sums.push(n)
    else if (parts[i] === '−') sums.push(-n)
    else sums.push(parts[i] === '×' ? sums.pop()! * n : sums.pop()! / n)
  }
  const paise = Math.round(sums.reduce((a, b) => a + b, 0) * 100)
  return Number.isSafeInteger(paise) ? paise : null
}
