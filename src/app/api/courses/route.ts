import { Pool } from 'pg'

const globalForPg = globalThis as unknown as {
  pgPool?: Pool
}

function createPgPool(): Pool {
  const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL

  if (!connectionString) {
    throw new Error('DIRECT_URL または DATABASE_URL が設定されていません。')
  }

  return new Pool({
    connectionString,
    ssl:
      process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: false }
        : false,
  })
}

export const db: Pool = globalForPg.pgPool ?? createPgPool()

if (process.env.NODE_ENV !== 'production') {
  globalForPg.pgPool = db
}