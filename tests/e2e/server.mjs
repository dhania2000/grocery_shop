// Starts the built app on a fresh throwaway database. Needs `pnpm build` and TEST_DATABASE_URL.
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import mysql from 'mysql2/promise'
import { migrate } from '../../scripts/migrate.mjs'

const server = process.env.TEST_DATABASE_URL
if (!server) throw new Error('Set TEST_DATABASE_URL, e.g. mysql://root@127.0.0.1:3417')
const db = await mysql.createConnection(server)
await db.query('DROP DATABASE IF EXISTS ad_test_e2e')
await db.query('CREATE DATABASE ad_test_e2e CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
await db.end()
const DATABASE_URL = `${server.replace(/\/$/, '')}/ad_test_e2e`
await migrate(DATABASE_URL, () => {})
const dir = path.join(os.tmpdir(), 'ad-e2e')
const at = new URL(DATABASE_URL)
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3105'], { stdio: 'inherit', env: { ...process.env, DB_HOST: at.hostname, DB_PORT: at.port, DB_USERNAME: at.username, DB_PASSWORD: decodeURIComponent(at.password), DB_NAME: 'ad_test_e2e', STORAGE_DIR: path.join(dir, 'files'), BACKUP_DIR: path.join(dir, 'backups'), SETUP_KEY: 'only-for-e2e', BACKUP_KEY: 'only-for-e2e-0123456789' } })
for (const s of ['SIGINT', 'SIGTERM', 'exit']) process.on(s, () => app.kill())
app.on('exit', (c) => process.exit(c ?? 0))
