// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ query: vi.fn(), load: vi.fn(), resume: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/engine/state', () => ({ load: (...a: unknown[]) => h.load(...a) }))
vi.mock('@controller/lib/outreach/workflows/webhooks', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/webhooks')>()
  return { ...real, resumeByToken: (...a: unknown[]) => h.resume(...a) }
})

import { GET, POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/form-waiting/[token]/route'

const TOKEN = 'B'.repeat(43)
const wait = { id: 'w', type: 'core.wait', config: { resume: 'form', formTitle: 'Pick a plan', formFields: { values: [{ fieldLabel: 'Plan', fieldType: 'text', requiredField: true }] }, formOptions: { formSubmittedText: 'Got it' } } }
const ctx = (token = TOKEN) => ({ params: Promise.resolve({ token }) })
const url = `http://localhost/api/webhooks/outreach-workflows/form-waiting/${TOKEN}`
const send = (pairs: Record<string, string>, token = TOKEN) =>
  POST(new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(pairs).toString() }), ctx(token))

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [{ id: 'r1', status: 'waiting', workflow_id: 'wf', version_id: 'v1', current_node_id: 'w', token: TOKEN }] })
  h.load.mockResolvedValue({ graph: { nodes: [wait], edges: [] }, nodes: new Map([['w', wait]]) })
  h.resume.mockResolvedValue({ found: true, runId: 'r1', resumed: true })
})

describe('/api/webhooks/outreach-workflows/form-waiting/[token]', () => {
  it('shows the waiting node form', async () => {
    const res = await GET(new NextRequest(url), ctx())
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('Pick a plan')
    expect(html).toContain('name="Plan"')
  })

  it('410s a token of the wrong shape or one no run waits on', async () => {
    expect((await GET(new NextRequest(url), ctx('short'))).status).toBe(410)
    h.query.mockResolvedValueOnce({ rows: [] })
    expect((await GET(new NextRequest(url), ctx())).status).toBe(410)
  })

  it('shows the form again with the error when a required field is empty', async () => {
    const res = await send({ Plan: '' })
    expect(await res.text()).toContain('Plan is required')
    expect(h.resume).not.toHaveBeenCalled()
  })

  it('resumes the run with the fields and shows the thank-you text; 410 once used', async () => {
    const res = await send({ Plan: 'Pro' })
    expect(await res.text()).toContain('Got it')
    expect(h.resume).toHaveBeenCalledWith(TOKEN, expect.objectContaining({ Plan: 'Pro', submittedAt: expect.any(String) }), {})
    h.resume.mockResolvedValueOnce({ found: false })
    expect((await send({ Plan: 'Pro' })).status).toBe(410)
  })
})
