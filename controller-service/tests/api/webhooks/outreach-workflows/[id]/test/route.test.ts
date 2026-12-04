// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ verify: vi.fn(), state: vi.fn(), capture: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ verifyWebhookToken: (...a: unknown[]) => h.verify(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/workflows/webhooks', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/webhooks')>()
  return { ...real, getListenState: (...a: unknown[]) => h.state(...a), captureSample: (...a: unknown[]) => h.capture(...a) }
})

import { POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/[id]/test/route'

const ID = '7d2a0a58-1111-4222-8333-444455556666'
const draft = (type = 'trigger.webhook') => ({ nodes: [{ id: 't', type, config: {}, position: { x: 0, y: 0 } }], edges: [] })
const call = (raw: string, id = ID) =>
  POST(new NextRequest(`http://localhost/api/webhooks/outreach-workflows/${id}/test`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-workflow-token': 'wfk_good' }, body: raw }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  h.verify.mockResolvedValue(true)
  h.state.mockResolvedValue({ graph: draft(), listening: true, until: '2026-12-05T10:02:00.000Z', sample: null })
  h.capture.mockResolvedValue(true)
})

describe('POST /api/webhooks/outreach-workflows/[id]/test', () => {
  it('keeps the call as the sample while listening and starts nothing', async () => {
    const res = await call(JSON.stringify({ order: 7 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ captured: true })
    expect(h.capture).toHaveBeenCalledWith(ID, { body: { order: 7 }, headers: expect.any(Object) })
  })

  it('409s when nobody is listening, 401s a wrong token, 404s a bad id or a workflow without a webhook trigger', async () => {
    h.state.mockResolvedValueOnce({ graph: draft(), listening: false, until: null, sample: null })
    expect((await call('{}')).status).toBe(409)
    h.verify.mockResolvedValueOnce(false)
    expect((await call('{}')).status).toBe(401)
    expect((await call('{}', 'nope')).status).toBe(404)
    h.state.mockResolvedValueOnce({ graph: draft('trigger.manual'), listening: true, until: null, sample: null })
    expect((await call('{}')).status).toBe(404)
    h.state.mockResolvedValueOnce(null)
    expect((await call('{}')).status).toBe(404)
    expect(h.capture).not.toHaveBeenCalled()
  })

  it('413s a body over 256 KB and 400s one that is not JSON', async () => {
    expect((await call(JSON.stringify({ blob: 'x'.repeat(256 * 1024 + 10) }))).status).toBe(413)
    expect((await call('not json')).status).toBe(400)
  })

  it('409s when the window closed between the check and the capture', async () => {
    h.capture.mockResolvedValueOnce(false)
    expect((await call('{}')).status).toBe(409)
  })
})
