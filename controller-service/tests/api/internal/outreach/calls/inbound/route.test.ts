import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { signServiceToken } from '@jeffi/service-auth'

const handleInboundCall = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/outreach/inbound-calls', async orig => ({ ...(await orig<object>()), handleInboundCall }))

import { POST } from '@controller/app/api/(internal)/internal/outreach/calls/inbound/route'

const url = 'http://localhost/api/internal/outreach/calls/inbound'
const TENANT = '00000000-0000-0000-0000-000000000000'
const token = (claims: Record<string, unknown> = {}) => `Bearer ${signServiceToken({ service: 'voice', tenantId: TENANT, ...claims } as any)}`
const req = (body: unknown, auth?: string) =>
  new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const BODY = { provider: 'twilio', providerCallId: 'CA-1', from: '+919800000001', to: '+15550001111' }

describe('POST /api/internal/outreach/calls/inbound', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    handleInboundCall.mockResolvedValue({ action: 'connect', callId: '55555555-5555-4555-8555-555555555555' })
  })

  it('is 401 without a voice token bound to no call', async () => {
    expect((await POST(req(BODY))).status).toBe(401)
    expect((await POST(req(BODY, 'Bearer garbage'))).status).toBe(401)
    expect((await POST(req(BODY, `Bearer ${signServiceToken({ service: 'messaging', tenantId: TENANT })}`))).status).toBe(401)
    // A token minted for one placed call cannot open a new one.
    expect((await POST(req(BODY, token({ callId: 'call-1' })))).status).toBe(401)
    expect(handleInboundCall).not.toHaveBeenCalled()
  })

  it('is 400 without the provider, its call id and the caller', async () => {
    for (const body of [{}, { ...BODY, provider: '' }, { ...BODY, providerCallId: '' }, { ...BODY, from: '' }, 'not json']) {
      const r = await POST(req(body, token()))
      expect(r.status, JSON.stringify(body)).toBe(400)
    }
    expect(handleInboundCall).not.toHaveBeenCalled()
  })

  it('answers what the router decided, never cached', async () => {
    const r = await POST(req(BODY, token()))
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await r.json()).toEqual({ action: 'connect', callId: '55555555-5555-4555-8555-555555555555' })
    expect(handleInboundCall).toHaveBeenCalledWith(expect.objectContaining({ provider: 'twilio', providerCallId: 'CA-1', from: '+919800000001', to: '+15550001111' }))

    handleInboundCall.mockResolvedValue({ action: 'reject', reason: 'no_workflow', say: 'Call you back.' })
    expect(await (await POST(req(BODY, token()))).json()).toEqual({ action: 'reject', reason: 'no_workflow', say: 'Call you back.' })
  })

  it('is 500 without the cause when routing throws', async () => {
    handleInboundCall.mockRejectedValue(new Error('pool exhausted'))
    const r = await POST(req(BODY, token()))
    expect(r.status).toBe(500)
    expect(await r.text()).not.toContain('pool exhausted')
  })
})
