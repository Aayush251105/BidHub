import { defineConfig } from 'vitest/config'

// Tests empty the tables, so they use their own database and never touch your data.
process.env.DATABASE_URL = 'postgres://bidhub:bidhub@localhost:5432/bidhub_test'
process.env.SESSION_SECRET = 'a-secret-used-only-in-tests'

export default defineConfig({
  test: {
    globalSetup: './test/create-test-database.ts',
    // The test files share one database, so they take turns.
    fileParallelism: false,
  },
})
