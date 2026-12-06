import pg from 'pg'
import { env } from '../config/env.js'
import { AppError, DatabaseNotConfiguredError } from '../shared/errors.js'

let pool: pg.Pool | undefined
const schemaNotReadyMessage = 'Cơ sở dữ liệu chưa được khởi tạo đầy đủ. Hãy chạy migration rồi thử lại.'

export function getPool(): pg.Pool {
  if (!env.DATABASE_URL) throw new DatabaseNotConfiguredError()

  if (!pool) {
    pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
    })

    pool.on('error', (error) => {
      console.error('PostgreSQL pool error', error)
    })
  }

  return pool
}

export async function closePool(): Promise<void> {
  if (!pool) return
  await pool.end()
  pool = undefined
}

export function databaseAccessError(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof AppError) return error
  const code = (error as NodeJS.ErrnoException).code ?? ''
  if (code === '42P01' || code === '42703' || code === '42883') {
    return new AppError(503, 'DATABASE_SCHEMA_NOT_READY', schemaNotReadyMessage)
  }
  if (code.startsWith('08') || ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P03', '28P01', '3D000', '42501', '57014'].includes(code)
    || /connection (?:timeout|terminated)|timeout expired/i.test(error.message)) {
    return new AppError(503, 'DATABASE_UNAVAILABLE', 'API chưa kết nối được PostGIS. Hãy khởi động hoặc kiểm tra kết nối cơ sở dữ liệu.')
  }
  return error
}

export async function checkDatabase(): Promise<{ database: string; postgis: string }> {
  try {
    const result = await getPool().query<{ database: string; postgis: string; schema_ready: boolean }>(
      `select current_database() as database, postgis_lib_version() as postgis,
        to_regclass('app_users') is not null and to_regclass('assets') is not null and to_regclass('incidents') is not null as schema_ready`,
    )
    const { database, postgis, schema_ready: schemaReady } = result.rows[0]!
    if (!schemaReady) {
      throw new AppError(503, 'DATABASE_SCHEMA_NOT_READY', schemaNotReadyMessage)
    }
    return { database, postgis }
  } catch (error) {
    throw databaseAccessError(error)
  }
}
