export function backup(o: { uri: string; secret: string; dir: string; storage: string }): Promise<{ name: string; size: number; sha256: string; rows: number }>
export function verify(file: string, secret: string): Promise<number>
export function restore(o: { uri: string; secret: string; file: string; storage?: string; log?: (s: string) => void }): Promise<number>
