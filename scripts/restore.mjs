import { restore, verify } from './backup-lib.mjs'
import { dbUrl } from './db-url.mjs'

const file = process.argv[2]
if (!file) {
  console.error('Usage: node scripts/restore.mjs <file.adb> [--check]\nRestores into the EMPTY database named in DATABASE_URL.')
  process.exit(1)
}
if (process.argv[3] === '--check') console.log(`Backup is good: ${await verify(file, process.env.BACKUP_KEY)} rows`)
else console.log(`Restored ${await restore({ uri: dbUrl(), secret: process.env.BACKUP_KEY, file, storage: process.env.STORAGE_DIR || 'storage' })} rows`)
