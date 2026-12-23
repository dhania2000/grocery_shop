/**
 * DATABASE_URL, ready for mysql2. MySQL 8 without TLS first hands over a key for the password; that is allowed only
 * when the database is on this same machine, where nobody can sit in between.
 */
export function dbUrl(env = process.env) {
  const url = env.DATABASE_URL?.trim()
  if (!url) return undefined
  const near = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url) && env.DATABASE_SSL !== 'true' && !url.includes('allowPublicKeyRetrieval')
  return near ? `${url}${url.includes('?') ? '&' : '?'}allowPublicKeyRetrieval=true` : url
}
