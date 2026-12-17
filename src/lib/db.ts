import { Pool } from 'pg'

const globalForPg = globalThis as unknown as {
  pgPool?: Pool
}

function createPgPool(): Pool {
  const connectionString = process.env.DATABASE_URL || process.env.DIRECT_URL

  if (!connectionString) {
    throw new Error('DATABASE_URL または DIRECT_URL が設定されていません。')
  }

  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1')

  return new Pool({
    connectionString,
    max: process.env.NODE_ENV === 'production' ? 3 : 5,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  })
}

export const db: Pool = globalForPg.pgPool ?? createPgPool()

if (process.env.NODE_ENV !== 'production') {
  globalForPg.pgPool = db
}