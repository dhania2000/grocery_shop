import mysql from 'mysql2/promise'
import { expect, test } from 'vitest'
import { dbUrl, missingDb } from '../scripts/db-url.mjs'

test('database address: separate values win, the old single one still works', () => {
  expect(dbUrl({ DATABASE_URL: 'mysql://a' })).toBe('mysql://a')
  expect(dbUrl({})).toBeUndefined()
  expect(dbUrl({ DB_HOST: 'h', DB_USER: 'u', DB_NAME: 'n', DATABASE_URL: 'mysql://a' })).toBe('mysql://u:@h:3306/n')
  expect(dbUrl({ DB_HOST: 'h', DATABASE_URL: 'mysql://a' })).toBeUndefined()
  expect(dbUrl({ DB_HOST: '127.0.0.1', DB_USER: 'u', DB_NAME: 'n' })).toMatch(/allowPublicKeyRetrieval=true$/)
  expect(missingDb({ DB_HOST: 'h' })).toEqual(['DB_USER', 'DB_NAME'])
})

test('a password with every kind of sign logs in', async () => {
  const at = new URL(process.env.TEST_DATABASE_URL!)
  const root = await mysql.createConnection(process.env.TEST_DATABASE_URL!)
  const password = 'a@b#c/d:e?f%25g&h +i"j'
  try {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.query("CREATE USER 'ad_test_user'@'%' IDENTIFIED BY ?", [password])
    await root.query('CREATE DATABASE IF NOT EXISTS ad_test_url')
    await root.query("GRANT ALL ON ad_test_url.* TO 'ad_test_user'@'%'")
    await root.query('FLUSH PRIVILEGES') // forget the cached password, as after a restart
    const c = await mysql.createConnection(dbUrl({ DB_HOST: at.hostname, DB_PORT: at.port, DB_USER: 'ad_test_user', DB_PASSWORD: password, DB_NAME: 'ad_test_url' })!)
    expect((await c.query('SELECT DATABASE() d'))[0]).toEqual([{ d: 'ad_test_url' }])
    await c.end()
  } finally {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.end()
  }
})
