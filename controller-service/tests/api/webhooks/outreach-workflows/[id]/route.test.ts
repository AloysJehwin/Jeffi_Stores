// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ getWorkflowRow: vi.fn(), getVersion: vi.fn(), verify: vi.fn(), startRun: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: (...a: unknown[]) => h.getWorkflowRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a), verifyWebhookToken: (...a: unknown[]) => h.verify(...a) }
})
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))

import { POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/[id]/route'

const ID = '7d2a0a58-1111-4222-8333-444455556666'
const graph = (trigger = 'trigger.webhook') => ({ nodes: [{ id: 't', type: trigger, config: {}, position: { x: 0, y: 0 } }], edges: [] })
const call = (body: unknown, opts: { id?: string; token?: string | null; raw?: string } = {}) =>
  POST(
    new NextRequest(`http://localhost/api/webhooks/outreach-workflows/${opts.id ?? ID}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(opts.token === null ? {} : { 'x-workflow-token': opts.token ?? 'wfk_good' }) },
      body: opts.raw ?? JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: opts.id ?? ID }) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.getWorkflowRow.mockResolvedValue({ id: ID, status: 'active', current_version_id: 'v1' })
  h.getVersion.mockResolvedValue({ graph: graph() })
  h.verify.mockResolvedValue(true)
  h.startRun.mockResolvedValue({ run: { id: 'run-1' } })
})

describe('POST /api/webhooks/outreach-workflows/[id]', () => {
  it('starts a run for the number (the older body shape) and returns its id', async () => {
    const res = await call({ phone: '9876543210', name: 'Ravi', businessName: 'Sharma Sweets', data: { plan: 'pro' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ runId: 'run-1' })
    expect(h.verify).toHaveBeenCalledWith(ID, 'wfk_good')
    expect(h.startRun).toHaveBeenCalledWith({
      workflowId: ID,
      subject: { type: 'phone', phone: '9876543210', display: { name: 'Ravi', business_name: 'Sharma Sweets' } },
      source: 'webhook',
      triggerData: { phone: '9876543210', plan: 'pro' },
    })
  })

  it('an older body with only a phone starts with no extra data', async () => {
    await call({ phone: '9876543210' })
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: expect.objectContaining({ type: 'phone' }), triggerData: { phone: '9876543210' } }))
  })

  it('401s a wrong or missing token without starting anything', async () => {
    h.verify.mockResolvedValue(false)
    expect((await call({ phone: '9876543210' })).status).toBe(401)
    expect((await call({ phone: '9876543210' }, { token: null })).status).toBe(401)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('404s an unknown, inactive, unpublished or non-webhook workflow, or a bad id', async () => {
    h.getWorkflowRow.mockResolvedValueOnce(null)
    expect((await call({ phone: '9876543210' })).status).toBe(404)
    h.getWorkflowRow.mockResolvedValueOnce({ id: ID, status: 'paused', current_version_id: 'v1' })
    expect((await call({ phone: '9876543210' })).status).toBe(404)
    h.getWorkflowRow.mockResolvedValueOnce({ id: ID, status: 'active', current_version_id: null })
    expect((await call({ phone: '9876543210' })).status).toBe(404)
    h.getVersion.mockResolvedValueOnce({ graph: graph('trigger.manual') })
    expect((await call({ phone: '9876543210' })).status).toBe(404)
    expect((await call({ phone: '9876543210' }, { id: 'not-a-uuid' })).status).toBe(404)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('400s a body that is not JSON or does not match', async () => {
    expect((await call(null, { raw: 'nope' })).status).toBe(400)
    expect((await call({ phone: '9876543210', data: 'x' })).status).toBe(400)
    h.getVersion.mockResolvedValueOnce({ graph: { nodes: [{ id: 't', type: 'trigger.webhook', config: { phonePath: 'customer.phone' }, position: { x: 0, y: 0 } }], edges: [] } })
    expect((await call({ customer: { phone: 'x' } })).status).toBe(400)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('a body without a phone starts a run with no subject, the body as its input (WP2.3)', async () => {
    expect((await call({ name: 'no phone' })).status).toBe(200)
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: { type: 'none' }, source: 'webhook', triggerData: { name: 'no phone' } }))
  })

  it('checks the body against the declared inputs: coerced values, the phone input as the subject, problems as 400', async () => {
    const config = { inputs: [{ name: 'mobile', type: 'phone', required: true }, { name: 'rating', type: 'number' }, { name: 'business_name', type: 'text' }] }
    h.getVersion.mockResolvedValue({ graph: { nodes: [{ id: 't', type: 'trigger.webhook', config, position: { x: 0, y: 0 } }], edges: [] } })
    expect((await call({ mobile: '98765 43210', rating: '4.6', business_name: ' Acme ', extra: 1 })).status).toBe(200)
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({
      subject: { type: 'phone', phone: '+919876543210', display: { business_name: 'Acme' } },
      triggerData: { mobile: '+919876543210', rating: 4.6, business_name: 'Acme', extra: 1 },
    }))
    h.startRun.mockClear()
    const res = await call({ rating: 'high' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.problems).toEqual([{ field: 'mobile', message: 'is required' }, { field: 'rating', message: 'must be a number' }])
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('the phonePath overrides the subject input', async () => {
    const config = { phonePath: 'customer.phone', inputs: [{ name: 'phone', type: 'phone' }] }
    h.getVersion.mockResolvedValue({ graph: { nodes: [{ id: 't', type: 'trigger.webhook', config, position: { x: 0, y: 0 } }], edges: [] } })
    await call({ phone: '9000000001', customer: { phone: '9000000002' } })
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: expect.objectContaining({ phone: '9000000002' }) }))
  })

  it('maps a skipped start to a status', async () => {
    h.startRun.mockResolvedValueOnce({ skipped: 'opted_out' })
    expect((await call({ phone: '9876543210' })).status).toBe(422)
    h.startRun.mockResolvedValueOnce({ skipped: 'bad_phone' })
    expect((await call({ phone: '9876543210' })).status).toBe(400)
    h.startRun.mockResolvedValueOnce({ skipped: 'already_running' })
    const res = await call({ phone: '9876543210' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'already_running' })
  })

  it('answers an engine error with its status, and hides other failures', async () => {
    const { WorkflowError } = await import('@controller/lib/outreach/workflows/store')
    h.startRun.mockRejectedValueOnce(new WorkflowError('Not a valid Indian mobile number: 123'))
    const bad = await call({ phone: '12345' })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'Not a valid Indian mobile number: 123' })
    h.startRun.mockRejectedValueOnce(new Error('db down'))
    const res = await call({ phone: '9876543210' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not start the run' })
  })
})
