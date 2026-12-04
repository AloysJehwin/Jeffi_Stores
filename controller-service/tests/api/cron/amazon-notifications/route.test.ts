import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ fetch: vi.fn(), query: vi.fn(), request: vi.fn(), plan: vi.fn() }))
vi.mock('@/lib/shared/aws-signing', () => ({ signedAwsFetch: m.fetch }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveAmazonCreds: vi.fn() }))
vi.mock('@/lib/amazon/client', () => ({ grantlessToken: vi.fn(), spApiRequest: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ getTenantPlan: m.plan }))
vi.mock('@/lib/shared/internal-http', () => ({ internalRequest: m.request }))

import { GET } from '@controller/app/api/(internal)/cron/amazon-notifications/route'

const ARN = 'arn:aws:sqs:ap-south-1:123456789012:amazon-orders'
const call = (auth: string | null = 'Bearer test-cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/amazon-notifications', { headers: auth ? { authorization: auth } : {} }))
const ok = (body: object) => ({ ok: true, json: async () => body, text: async () => '' })
const message = (handle: string, orderId: string) => ({
  MessageId: handle,
  ReceiptHandle: handle,
  Body: JSON.stringify({ NotificationType: 'ORDER_CHANGE', Payload: { OrderChangeNotification: { SellerId: 'SELLER1', AmazonOrderId: orderId } } }),
})
/** One batch from the queue, then empty. */
const queue = (messages: object[]) => {
  let served = false
  m.fetch.mockImplementation(async (req: any) => {
    if (!String(req.headers['x-amz-target']).endsWith('ReceiveMessage')) return ok({})
    if (served) return ok({})
    served = true
    return ok({ Messages: messages })
  })
}
const deleted = () =>
  m.fetch.mock.calls
    .map(c => c[0])
    .filter(r => r.headers['x-amz-target'] === 'AmazonSQS.DeleteMessageBatch')
    .flatMap(r => JSON.parse(r.body).Entries.map((e: any) => e.ReceiptHandle))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  vi.stubEnv('AMAZON_SP_SQS_ARN', ARN)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m.query.mockResolvedValue({ rows: [{ tenant_id: '00000000-0000-0000-0000-000000000000', slug: null, kind: null }] })
  m.request.mockResolvedValue({ ok: true, status: 200, body: '{}' })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('GET /api/cron/amazon-notifications', () => {
  it('rejects a missing or wrong secret without reading the queue', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(m.fetch).not.toHaveBeenCalled()
  })

  it('skips when no queue is configured', async () => {
    vi.stubEnv('AMAZON_SP_SQS_ARN', '')
    expect(await (await call()).json()).toEqual({ skipped: 'not_configured' })
    expect(m.fetch).not.toHaveBeenCalled()
  })

  it('has the store read the changed orders, then deletes the messages and the unreadable ones', async () => {
    queue([message('h1', '111-1111111-1111111'), message('h2', '111-1111111-1111111'), { MessageId: 'x', ReceiptHandle: 'h3', Body: 'not json' }])
    expect(await (await call()).json()).toEqual({ received: 3, delivered: 2, ignored: 1, failed: 0 })
    expect(m.request).toHaveBeenCalledTimes(1)
    expect(m.request.mock.calls[0][0]).toMatch(/\/api\/cron\/amazon-orders$/)
    expect(JSON.parse(m.request.mock.calls[0][1].body)).toEqual({ orderIds: ['111-1111111-1111111'] })
    expect(deleted().sort()).toEqual(['h1', 'h2', 'h3'])
  })

  it('leaves a message on the queue when the store fails to read the order', async () => {
    queue([message('h1', '111-1111111-1111111')])
    m.request.mockResolvedValue({ ok: false, status: 500, body: '' })
    expect(await (await call()).json()).toEqual({ received: 1, delivered: 0, ignored: 0, failed: 1 })
    expect(deleted()).toEqual([])
  })

  it('502 with the reason when the queue cannot be read', async () => {
    m.fetch.mockResolvedValue({ ok: false, status: 403, text: async () => 'AccessDenied', json: async () => ({}) })
    const res = await call()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('403')
  })
})
