// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { saveApplication } = vi.hoisted(() => ({ saveApplication: vi.fn() }))
vi.mock('@controller/lib/partners/apply', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/partners/apply')>()), saveApplication }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }) }))

import { POST } from '@controller/app/api/(ecom)/ecom/partners/apply/route'
import { resetApplicationLimit } from '@controller/lib/partners/apply'

const BODY = { name: 'Asha', email: 'asha@firm.in', phone: '9876543210', firm: 'Firm', partnerType: 'ca', city: 'Raipur', state: 'CG', clientCount: 40, hp: '' }
const req = (body: unknown, extra: Record<string, string> = {}) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/partners/apply', {
    method: 'POST',
    headers: { host: 'ecom.jeffistores.in', origin: 'https://ecom.jeffistores.in', 'x-forwarded-for': '203.0.113.9', 'content-type': 'application/json', ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('POST /api/ecom/partners/apply', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetApplicationLimit()
    saveApplication.mockResolvedValue(undefined)
  })

  it('stores a valid application', async () => {
    const res = await POST(req(BODY))
    expect(res.status).toBe(200)
    expect(saveApplication).toHaveBeenCalledWith(expect.objectContaining({ email: 'asha@firm.in', partnerType: 'ca', clientCount: 40 }))
  })

  it('names the bad field, and answers a filled honeypot without storing', async () => {
    const bad = await POST(req({ ...BODY, email: 'nope' }))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'invalid', field: 'email' })
    expect((await POST(req('not json'))).status).toBe(400)
    expect((await POST(req({ ...BODY, hp: 'http://spam' }))).status).toBe(200)
    expect(saveApplication).not.toHaveBeenCalled()
  })

  it('refuses other origins and limits an address', async () => {
    expect((await POST(req(BODY, { origin: 'https://evil.example' }))).status).toBe(403)
    for (let i = 0; i < 5; i++) await POST(req(BODY))
    expect((await POST(req(BODY))).status).toBe(429)
  })

  it('answers 500 when the save fails', async () => {
    saveApplication.mockRejectedValue(new Error('db'))
    expect((await POST(req(BODY))).status).toBe(500)
  })
})
