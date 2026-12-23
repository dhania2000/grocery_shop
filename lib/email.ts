export const EMAIL_WRONG = 'सही ईमेल डालें, जैसे naam@gmail.com'

/** The one spelling an email is kept and looked up in. Empty when it is not an email. */
export function emailOf(v: unknown) {
  const s = String(v ?? '').trim().toLowerCase()
  return s.length <= 190 && /^[a-z0-9._%+'-]+@([a-z0-9-]+\.)+[a-z]{2,}$/.test(s) ? s : ''
}
