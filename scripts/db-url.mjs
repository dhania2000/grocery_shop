const LOCAL = ['localhost', '127.0.0.1', '::1', '[::1]']

/** DB_* names that still have to be filled in. */
export const missingDb = (env = process.env) => ['DB_HOST', 'DB_USER', 'DB_NAME'].filter((k) => !env[k]?.trim())

/**
 * The database address from DB_HOST, DB_PORT, DB_USER, DB_PASSWORD and DB_NAME. Any character may be used in the password.
 * DATABASE_URL still works, and is used only when none of these is set.
 */
export function dbUrl(env = process.env) {
  const missing = missingDb(env)
  if (missing.length === 3) return env.DATABASE_URL || undefined
  if (missing.length) return undefined
  const [host, user, name] = [env.DB_HOST, env.DB_USER, env.DB_NAME].map((v) => v.trim())
  // MySQL 8 without TLS first hands over a key for the password. On this machine, or a private network the owner
  // vouches for, nobody sits in between; anywhere else use DATABASE_SSL=true.
  const near = env.DATABASE_SSL !== 'true' && (LOCAL.includes(host) || env.DB_PRIVATE_NETWORK === 'true')
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(env.DB_PASSWORD ?? '')}@${host}:${env.DB_PORT?.trim() || 3306}/${encodeURIComponent(name)}${near ? '?allowPublicKeyRetrieval=true' : ''}`
}
