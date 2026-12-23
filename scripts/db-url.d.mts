type Env = Record<string, string | undefined>
export function missingDb(env?: Env): string[]
export function dbUrl(env?: Env): string | undefined
