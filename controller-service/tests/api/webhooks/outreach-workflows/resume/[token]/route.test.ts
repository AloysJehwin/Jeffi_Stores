// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ resume: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/workflows/webhooks', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/webhooks')>()
  return { ...real, resumeByToken: (...a: unknown[]) => h.resume(...a) }
})

import { POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/resume/[token]/route'

const TOKEN = 'A'.repeat(43)
const call = (raw: string, token = TOKEN) =>
  POST(new NextRequest(`http://localhost/api/webhooks/outreach-workflows/resume/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }), { params: Promise.resolve({ token }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.resume.mockResolvedValue({ found: true, runId: 'r1', resumed: true })
})

describe('POST /api/webhooks/outreach-workflows/resume/[token]', () => {
  it('resumes the run with the JSON body and answers 200', async () => {
    const res = await call(JSON.stringify({ approved: true }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, runId: 'r1' })
    expect(h.resume).toHaveBeenCalledWith(TOKEN, { approved: true }, expect.any(Object))
  })

  it('passes a text body through as text and an empty body as null', async () => {
    await call('plain words')
    expect(h.resume.mock.calls[0][1]).toBe('plain words')
    await call('')
    expect(h.resume.mock.calls[1][1]).toBeNull()
  })

  it('answers 410 once the link was used or timed out (single use), 404 for a token of the wrong shape', async () => {
    h.resume.mockResolvedValueOnce({ found: false })
    expect((await call('{}')).status).toBe(410)
    expect((await call('{}', 'short')).status).toBe(404)
  })

  it('answers 202 when the run was busy and the inbox keeps the call', async () => {
    h.resume.mockResolvedValueOnce({ found: true, runId: 'r1', resumed: false })
    const res = await call('{}')
    expect(res.status).toBe(202)
    expect((await res.json()).accepted).toBe(true)
  })

  it('413s a body over 256 KB and 500s an unexpected failure', async () => {
    expect((await call(JSON.stringify({ blob: 'x'.repeat(256 * 1024 + 10) }))).status).toBe(413)
    expect(h.resume).not.toHaveBeenCalled()
    h.resume.mockRejectedValueOnce(new Error('db down'))
    expect((await call('{}')).status).toBe(500)
  })
})
