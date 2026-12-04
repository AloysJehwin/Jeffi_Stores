import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn(), resolveRequestTenant: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))
vi.mock('@/lib/channels/alerts-engine', () => ({ runChannelAlerts: vi.fn() }))
vi.mock('@/lib/amazon/client', () => ({ amazonConfigured: vi.fn() }))
vi.mock('@/lib/amazon/alerts', () => ({ AMAZON_RULES: ['rule'] }))
vi.mock('@/lib/amazon/orders', () => ({ importAmazonOrders: vi.fn(), importAmazonOrdersById: vi.fn(), ordersEnabled: vi.fn() }))
vi.mock('@/lib/amazon/notifications', () => ({ ORDER_ID: /^\d{3}-\d{7}-\d{7}$/ }))

import { GET, POST } from '@admin/app/api/(internal)/cron/amazon-orders/route'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { ChannelJobBusyError } from '@/lib/channels/sync-run'
import { runChannelAlerts } from '@/lib/channels/alerts-engine'
import { amazonConfigured } from '@/lib/amazon/client'
import { importAmazonOrders, importAmazonOrdersById, ordersEnabled } from '@/lib/amazon/orders'


const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/amazon-orders', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.CRON_SECRET = 'test-cron-secret'
  vi.mocked(amazonConfigured).mockResolvedValue(true)
  vi.mocked(ordersEnabled).mockResolvedValue(true)
})

describe('GET /api/cron/amazon-orders', () => {
  it('401 without the cron secret or with a wrong one, and runs nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    delete process.env.CRON_SECRET
    expect((await run('Bearer undefined')).status).toBe(401)
    expect(importAmazonOrders).not.toHaveBeenCalled()
  })

  it('skips as not_connected when Amazon is not connected', async () => {
    vi.mocked(amazonConfigured).mockResolvedValue(false)
    const res = await run(OK)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: 'not_connected' })
    expect(importAmazonOrders).not.toHaveBeenCalled()
  })

  it('skips as disabled when order import is switched off', async () => {
    vi.mocked(ordersEnabled).mockResolvedValue(false)
    const res = await run(OK)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: 'disabled' })
    expect(importAmazonOrders).not.toHaveBeenCalled()
  })

  it('skips as not_connected when the connection check throws', async () => {
    vi.mocked(amazonConfigured).mockRejectedValue(new Error('creds unreadable'))
    expect(await (await run(OK)).json()).toEqual({ skipped: 'not_connected' })
    expect(importAmazonOrders).not.toHaveBeenCalled()
  })

  it('runs the job and returns its status, counts and the alerts it raised', async () => {
    vi.mocked(importAmazonOrders).mockResolvedValue({ status: 'success', counts: { rows: 3 }, errors: [] } as any)
    vi.mocked(runChannelAlerts).mockResolvedValue({ raised: 2 } as any)
    const res = await run(OK)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'success', counts: { rows: 3 }, errors: 0, alerts: { raised: 2 } })
    expect(importAmazonOrders).toHaveBeenCalledTimes(1)
    expect(runChannelAlerts).toHaveBeenCalledWith(['rule'])
  })

  it('skips as running when the job is already running', async () => {
    vi.mocked(importAmazonOrders).mockRejectedValue(new ChannelJobBusyError('amazon_sync' as any))
    const res = await run(OK)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: 'running' })
  })

  it('skips as not_connected when the provider connection is gone mid-run', async () => {
    vi.mocked(importAmazonOrders).mockRejectedValue(new IntegrationNotConnectedError('x', 't1'))
    expect(await (await run(OK)).json()).toEqual({ skipped: 'not_connected' })
  })

  it('500 with the message when the provider API throws', async () => {
    vi.mocked(importAmazonOrders).mockRejectedValue(new Error('provider down'))
    const res = await run(OK)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'provider down' })
  })
})

describe('POST /api/cron/amazon-orders (order-change notifications)', () => {
  const post = (body: unknown, auth: string | null = OK) =>
    POST(new NextRequest('http://localhost/api/cron/amazon-orders', { method: 'POST', body: JSON.stringify(body), headers: auth ? { authorization: auth } : {} }))

  it('401 without the cron secret, reading nothing', async () => {
    expect((await post({ orderIds: ['111-1111111-1111111'] }, null)).status).toBe(401)
    expect(importAmazonOrdersById).not.toHaveBeenCalled()
  })

  it('reads only the well-formed order ids named', async () => {
    vi.mocked(importAmazonOrdersById).mockResolvedValue({ fetched: 1, recorded: 1 })
    const res = await post({ orderIds: ['111-1111111-1111111', '../x', 5] })
    expect(await res.json()).toEqual({ fetched: 1, recorded: 1 })
    expect(importAmazonOrdersById).toHaveBeenCalledWith(['111-1111111-1111111'])
    expect(importAmazonOrders).not.toHaveBeenCalled()
  })

  it('500 when an order could not be read, so the message is kept', async () => {
    vi.mocked(importAmazonOrdersById).mockResolvedValue({ fetched: 0, recorded: 0, error: 'throttled' })
    expect((await post({ orderIds: ['111-1111111-1111111'] })).status).toBe(500)
  })
})
