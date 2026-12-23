const LOCAL = ['localhost', '127.0.0.1', '::1', '[::1]']
/** The first of these names that is filled in; capital or small letters do not matter. */
const pick = (env, ...names) => {
  for (const n of names) for (const k in env) if (k.toUpperCase() === n && env[k]?.trim()) return env[k].trim()
}
const parts = (env) => ({ DB_HOST: pick(env, 'DB_HOST', 'DB_HOSTNAME'), DB_USERNAME: pick(env, 'DB_USERNAME', 'DB_USER'), DB_NAME: pick(env, 'DB_NAME', 'DB_DATABASE') })

/** Which of the needed DB_ values are still empty. */
export const missingDb = (env = process.env) => Object.entries(parts(env)).filter(([, v]) => !v).map(([k]) => k)

/**
 * The database address for mysql2, from DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD and DB_NAME. Any character may be
 * used in the password. DATABASE_URL is read only when none of these is set.
 */
export function dbUrl(env = process.env) {
  const missing = missingDb(env)
  let url
  if (missing.length === 3) url = pick(env, 'DATABASE_URL')
  else if (!missing.length) {
    const p = parts(env)
    url = `mysql://${encodeURIComponent(p.DB_USERNAME)}:${encodeURIComponent(pick(env, 'DB_PASSWORD') ?? '')}@${p.DB_HOST}:${pick(env, 'DB_PORT') ?? 3306}/${encodeURIComponent(p.DB_NAME)}`
  }
  if (!url) return undefined
  // MySQL 8 without TLS first hands over a key for the password. That is safe only when the database is on this machine.
  const host = /@(\[[^\]]+\]|[^@:/]+)(?::\d+)?\/[^@]*$/.exec(url)?.[1] ?? ''
  const near = LOCAL.includes(host) && env.DATABASE_SSL !== 'true' && !url.includes('allowPublicKeyRetrieval')
  return near ? `${url}${url.includes('?') ? '&' : '?'}allowPublicKeyRetrieval=true` : url
}
