import mysql from 'mysql2/promise'
import { expect, test } from 'vitest'
import { dbProblem } from '@/lib/server/mysql'
import { dbUrl, missingDb } from '../scripts/db-url.mjs'

const five = { DB_HOST: 'db.example.com', DB_PORT: '3307', DB_USERNAME: 'u', DB_PASSWORD: 'p', DB_NAME: 'n' }
test('database address: the five values win, the single one still works, small letters are fine', () => {
  expect(dbUrl({})).toBeUndefined()
  expect(dbUrl({ ...five, DATABASE_URL: 'mysql://old' })).toBe('mysql://u:p@db.example.com:3307/n')
  expect(dbUrl({ DB_HOST: 'h', DB_Username: 'u', DB_NAME: 'n' })).toBe('mysql://u:@h:3306/n')
  expect(dbUrl({ DATABASE_URL: 'mysql://u:p@h/n' })).toBe('mysql://u:p@h/n')
  expect(dbUrl({ DB_HOST: 'h', DATABASE_URL: 'mysql://old' })).toBeUndefined()
  expect(missingDb({ DB_HOST: 'h' })).toEqual(['DB_USERNAME', 'DB_NAME'])
  expect(dbUrl({ ...five, DB_HOST: '127.0.0.1' })).toMatch(/allowPublicKeyRetrieval=true$/)
  expect(dbUrl({ ...five, DB_PASSWORD: 'x@localhost/y' })).not.toMatch(/allowPublicKeyRetrieval/)
})

test('any password logs in; a wrong value is named', async () => {
  const at = new URL(process.env.TEST_DATABASE_URL!)
  const root = await mysql.createConnection(process.env.TEST_DATABASE_URL!)
  const good = { DB_HOST: at.hostname, DB_PORT: at.port, DB_USERNAME: 'ad_test_user', DB_PASSWORD: 'a@b#c/d:e?f%25g&h +i"j', DB_NAME: 'ad_test_url' }
  const why = (env: Record<string, string>) => mysql.createConnection(dbUrl(env)!).then(async (c) => { try { await c.query('SELECT 1 FROM shops') } finally { await c.end() } }).then(() => 'ok', dbProblem)
  try {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.query("CREATE USER 'ad_test_user'@'%' IDENTIFIED BY ?", [good.DB_PASSWORD])
    await root.query('DROP DATABASE IF EXISTS ad_test_url')
    await root.query('CREATE DATABASE ad_test_url')
    await root.query("GRANT ALL ON ad_test_url.* TO 'ad_test_user'@'%'")
    await root.query('FLUSH PRIVILEGES') // forget the cached password, as after a restart
    expect(await why(good)).toMatch(/टेबल नहीं बनी/)
    expect(await why({ ...good, DB_PASSWORD: 'galat' })).toMatch(/DB_PASSWORD गलत/)
    expect(await why({ ...good, DB_NAME: 'aur_koi' })).toMatch(/DB_NAME गलत/)
    expect(await why({ ...good, DB_PORT: '1' })).toMatch(/जवाब नहीं/)
    await root.query('CREATE TABLE ad_test_url.shops (id INT)')
    expect(await why(good)).toBe('ok')
  } finally {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.end()
  }
})
