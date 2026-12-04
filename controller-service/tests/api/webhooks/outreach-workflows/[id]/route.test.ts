// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ getWorkflowRow: vi.fn(), getVersion: vi.fn(), verify: vi.fn(), startRun: vi.fn(), upsert: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: (...a: unknown[]) => h.getWorkflowRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a), verifyWebhookToken: (...a: unknown[]) => h.verify(...a) }
})
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a), upsertWorkflowContact: (...a: unknown[]) => h.upsert(...a) }))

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
  h.getWorkflowRow.mockResolvedValue({ id: ID, status: 'active', audience: 'lead', current_version_id: 'v1' })
  h.getVersion.mockResolvedValue({ graph: graph() })
  h.verify.mockResolvedValue(true)
  h.upsert.mockResolvedValue({ id: 'c1' })
  h.startRun.mockResolvedValue({ run: { id: 'run-1' } })
})

describe('POST /api/webhooks/outreach-workflows/[id]', () => {
  it('starts a run for the number and returns its id', async () => {
    const res = await call({ phone: '9876543210', name: 'Ravi', businessName: 'Sharma Sweets', data: { plan: 'pro' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ runId: 'run-1' })
    expect(h.verify).toHaveBeenCalledWith(ID, 'wfk_good')
    expect(h.upsert).toHaveBeenCalledWith('lead', { phone: '9876543210', name: 'Ravi', businessName: 'Sharma Sweets' })
    expect(h.startRun).toHaveBeenCalledWith({ workflowId: ID, subject: { type: 'contact', id: 'c1' }, source: 'webhook', triggerData: { plan: 'pro' } })
  })

  it('uses the shopper audience for a shopper workflow and an empty data object by default', async () => {
    h.getWorkflowRow.mockResolvedValue({ id: ID, status: 'active', audience: 'shopper', current_version_id: 'v1' })
    await call({ phone: '9876543210' })
    expect(h.upsert).toHaveBeenCalledWith('shopper', expect.anything())
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ triggerData: {} }))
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
    h.getWorkflowRow.mockResolvedValueOnce({ id: ID, status: 'paused', audience: 'lead', current_version_id: 'v1' })
    expect((await call({ phone: '9876543210' })).status).toBe(404)
    h.getWorkflowRow.mockResolvedValueOnce({ id: ID, status: 'active', audience: 'lead', current_version_id: null })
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

  it('a body without a phone starts a run with no contact, the body as its data (WP2.3)', async () => {
    expect((await call({ name: 'no phone' })).status).toBe(200)
    expect(h.upsert).not.toHaveBeenCalled()
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: { type: 'none', id: null }, source: 'webhook', triggerData: { name: 'no phone' } }))
  })

  it('400s data missing a trigger field the graph reads, as a test run would', async () => {
    h.getVersion.mockResolvedValue({ graph: { nodes: [...graph().nodes, { id: 's', type: 'set', config: { values: { o: '{{trigger.data.order}}' } }, position: { x: 0, y: 0 } }], edges: [] } })
    const res = await call({ phone: '9876543210', data: {} })
    expect(res.status).toBe(400)
    expect((await res.json()).missing).toEqual(['order'])
    expect((await call({ phone: '9876543210', data: { order: 'A1' } })).status).toBe(200)
  })

  it('maps a skipped start to a status', async () => {
    h.startRun.mockResolvedValueOnce({ skipped: 'opted_out' })
    expect((await call({ phone: '9876543210' })).status).toBe(422)
    h.startRun.mockResolvedValueOnce({ skipped: 'already_running' })
    const res = await call({ phone: '9876543210' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'already_running' })
  })

  it('answers a bad number from the contact helper, and hides other failures', async () => {
    const { WorkflowError } = await import('@controller/lib/outreach/workflows/store')
    h.upsert.mockRejectedValueOnce(new WorkflowError('Not a valid Indian mobile number: 123'))
    const bad = await call({ phone: '12345' })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'Not a valid Indian mobile number: 123' })
    h.upsert.mockRejectedValueOnce(new Error('db down'))
    const res = await call({ phone: '9876543210' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not start the run' })
  })
})
