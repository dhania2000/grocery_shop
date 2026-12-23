import { backup } from './backup-lib.mjs'

const r = await backup({ uri: process.env.DATABASE_URL, secret: process.env.BACKUP_KEY, dir: process.env.BACKUP_DIR || 'backups', storage: process.env.STORAGE_DIR || 'storage' })
console.log(`Backup ready: ${r.name} (${r.rows} rows, ${Math.ceil(r.size / 1024)} KB)`)
