import { describe, it, expect, vi, afterEach } from 'vitest'

const startNextTelemetry = vi.fn()
const logRequestError = vi.fn()
vi.mock('@jeffi/telemetry/next', () => ({
  startNextTelemetry: (...a: unknown[]) => startNextTelemetry(...a),
  logRequestError: (...a: unknown[]) => logRequestError(...a),
}))
vi.mock('@/lib/shared/redis', () => ({ default: { set: vi.fn().mockResolvedValue('OK') } }))

import { currentTraceId } from '@/lib/shared/otel'
import { onRequestError, register } from '@/instrumentation'

afterEach(() => {
  startNextTelemetry.mockClear()
  logRequestError.mockClear()
  for (const k of ['NEXT_RUNTIME', 'JEFFI_APP', 'IN_PROCESS_CRON']) delete process.env[k]
})

describe('telemetry in instrumentation', () => {
  it('starts in the Node runtime only, independent of the cron gate', async () => {
    process.env.IN_PROCESS_CRON = 'false'
    process.env.JEFFI_APP = 'admin'
    process.env.NEXT_RUNTIME = 'edge'
    await register()
    expect(startNextTelemetry).not.toHaveBeenCalled()
    process.env.NEXT_RUNTIME = 'nodejs'
    await register()
    expect(startNextTelemetry).toHaveBeenCalledWith(expect.objectContaining({ app: 'admin' }))
  })

  it('takes the store from the host, never a client-assertable tenant header', async () => {
    process.env.IN_PROCESS_CRON = 'false'
    process.env.NEXT_RUNTIME = 'nodejs'
    await register()
    const { tenantFromHost } = startNextTelemetry.mock.calls[0][0]
    expect(tenantFromHost('acme.jeffistores.in')).toBe('acme')
    expect(tenantFromHost('admin.jeffistores.in')).toBeNull()
  })

  it('reports request errors', async () => {
    process.env.NEXT_RUNTIME = 'nodejs'
    const error = new Error('boom')
    await onRequestError(error, { path: '/x', method: 'GET' }, { routePath: '/x' })
    expect(logRequestError).toHaveBeenCalledWith(error, { path: '/x', method: 'GET' }, { routePath: '/x' })
  })

  it('has no trace id outside a request', () => {
    expect(currentTraceId()).toBeNull()
  })
})
