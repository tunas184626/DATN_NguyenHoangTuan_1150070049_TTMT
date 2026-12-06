import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authorizeRoles } from './middleware/authorization.js'
import { errorHandler } from './middleware/error-handler.js'
import { healthRouter } from './modules/health/routes.js'

const { query } = vi.hoisted(() => ({ query: vi.fn() }))

vi.mock('pg', () => ({ default: { Pool: class { query = query; on() {} } } }))
vi.mock('./config/env.js', () => ({ env: { DATABASE_URL: 'postgresql://localhost/webgis', AUTH_MODE: 'supabase' } }))

function api() {
  const app = express()
  app.use('/health', healthRouter)
  app.get('/auth/me', (_request, response, next) => {
    response.locals.user = { id: '00000000-0000-4000-8000-000000000001' }
    next()
  }, authorizeRoles('admin'), (_request, response) => {
    response.json({ profile: response.locals.profile })
  })
  app.use(errorHandler)
  return request(app)
}

beforeEach(() => query.mockReset())

describe('PostGIS readiness and login', () => {
  it('reports a missing schema before accepting application traffic', async () => {
    query.mockResolvedValue({ rows: [{ database: 'webgis', postgis: '3.5.2', schema_ready: false }] })
    const response = await api().get('/health/ready').expect(503)
    expect(response.body.error.code).toBe('DATABASE_SCHEMA_NOT_READY')
  })

  it('distinguishes an inaccessible database from a user with no assigned role', async () => {
    query.mockRejectedValueOnce(Object.assign(new Error('Connection failed'), { code: 'ECONNREFUSED' }))
    query.mockRejectedValueOnce(Object.assign(new Error('Missing role table'), { code: '42P01' }))
    query.mockResolvedValueOnce({ rows: [] })
    const app = api()
    for (const [status, code] of [[503, 'DATABASE_UNAVAILABLE'], [503, 'DATABASE_SCHEMA_NOT_READY'], [403, 'USER_NOT_PROVISIONED']] as const) {
      const response = await app.get('/auth/me').expect(status)
      expect(response.body.error.code).toBe(code)
    }
  })

  it('preserves the usual application identity for a provisioned account', async () => {
    query.mockResolvedValue({ rows: [{ display_name: 'Admin', role: 'admin' }] })
    const response = await api().get('/auth/me').expect(200)
    expect(response.body.profile).toEqual({ displayName: 'Admin', role: 'admin' })
  })
})
