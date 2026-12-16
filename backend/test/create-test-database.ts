import { execSync } from 'node:child_process'
import { Client } from 'pg'

/** Runs once before all the tests. Starts from a new database, so old data cannot interfere. */
export default async function createTestDatabase() {
  const client = new Client('postgres://bidhub:bidhub@localhost:5432/postgres')
  await client.connect()
  await client.query('drop database if exists bidhub_test with (force)')
  await client.query('create database bidhub_test')
  await client.end()

  execSync('npx drizzle-kit push --force')
}
