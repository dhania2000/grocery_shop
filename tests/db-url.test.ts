import mysql from 'mysql2/promise'
import { expect, test } from 'vitest'
import { dbUrl } from '../scripts/db-url.mjs'

test('database address: password key exchange only on this machine', () => {
  expect(dbUrl({})).toBeUndefined()
  expect(dbUrl({ DATABASE_URL: 'mysql://u:p@db.example.com:3306/n' })).toBe('mysql://u:p@db.example.com:3306/n')
  expect(dbUrl({ DATABASE_URL: 'mysql://u:p@localhost/n' })).toBe('mysql://u:p@localhost/n?allowPublicKeyRetrieval=true')
  expect(dbUrl({ DATABASE_URL: 'mysql://u:p@localhost/n', DATABASE_SSL: 'true' })).toBe('mysql://u:p@localhost/n')
})

test('a password with every kind of sign logs in when written in %-form', async () => {
  const at = new URL(process.env.TEST_DATABASE_URL!)
  const root = await mysql.createConnection(process.env.TEST_DATABASE_URL!)
  const password = 'a@b#c/d:e?f%25g&h +i"j'
  try {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.query("CREATE USER 'ad_test_user'@'%' IDENTIFIED BY ?", [password])
    await root.query('CREATE DATABASE IF NOT EXISTS ad_test_url')
    await root.query("GRANT ALL ON ad_test_url.* TO 'ad_test_user'@'%'")
    await root.query('FLUSH PRIVILEGES') // forget the cached password, as after a restart
    const c = await mysql.createConnection(dbUrl({ DATABASE_URL: `mysql://ad_test_user:${encodeURIComponent(password)}@${at.host}/ad_test_url` })!)
    expect((await c.query('SELECT DATABASE() d'))[0]).toEqual([{ d: 'ad_test_url' }])
    await c.end()
  } finally {
    await root.query("DROP USER IF EXISTS 'ad_test_user'@'%'")
    await root.end()
  }
})
