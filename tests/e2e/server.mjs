// Starts the built app on a fresh throwaway database. Needs `pnpm build` and TEST_DATABASE_URL.
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import mysql from 'mysql2/promise'
import { migrate } from '../../scripts/migrate.mjs'

const server = process.env.TEST_DATABASE_URL
if (!server) throw new Error('Set TEST_DATABASE_URL, e.g. mysql://root@127.0.0.1:3417')
const port = process.env.E2E_PORT || '3105'
const name = port === '3105' ? 'ad_test_e2e' : `ad_test_e2e_${port}`
const db = await mysql.createConnection(server)
await db.query(`DROP DATABASE IF EXISTS ${name}`)
await db.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
await db.end()
const DATABASE_URL = `${server.replace(/\/$/, '')}/${name}`
await migrate(DATABASE_URL, () => {})
const dir = path.join(os.tmpdir(), port === '3105' ? 'ad-e2e' : `ad-e2e-${port}`)
const at = new URL(DATABASE_URL)
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', port], { stdio: 'inherit', env: { ...process.env, DB_HOST: at.hostname, DB_PORT: at.port, DB_USERNAME: at.username, DB_PASSWORD: decodeURIComponent(at.password), DB_NAME: name, STORAGE_DIR: path.join(dir, 'files'), BACKUP_DIR: path.join(dir, 'backups'), BACKUP_KEY: 'only-for-e2e-0123456789' } })
for (const s of ['SIGINT', 'SIGTERM', 'exit']) process.on(s, () => app.kill())
app.on('exit', (c) => process.exit(c ?? 0))
