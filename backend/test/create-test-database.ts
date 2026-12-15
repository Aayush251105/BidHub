import { execSync } from 'node:child_process'
import { Client } from 'pg'

/** Runs once before all the tests. */
export default async function createTestDatabase() {
  const client = new Client('postgres://bidhub:bidhub@localhost:5432/postgres')
  await client.connect()
  const existing = await client.query("select 1 from pg_database where datname = 'bidhub_test'")
  if (existing.rowCount === 0) await client.query('create database bidhub_test')
  await client.end()

  execSync('npx drizzle-kit push --force')
}
