import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ validate: vi.fn(), resolve: vi.fn(), ownerOutreach: vi.fn(), ownerInbox: vi.fn(), outreach: vi.fn(), customerInbound: vi.fn() }))
vi.mock('twilio', () => ({ default: { validateRequest: h.validate } }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: vi.fn() }))
vi.mock('@controller/lib/support/inbound', () => ({ handleInboundWhatsApp: h.customerInbound }))
vi.mock('@controller/lib/owner-support/inbound', () => ({ handleOwnerWhatsApp: h.ownerInbox }))
vi.mock('@/lib/support/agent', () => ({ onCustomerMessage: vi.fn() }))
vi.mock('@controller/lib/admin-agent/whatsapp', () => ({ routeAdminWhatsApp: vi.fn() }))
vi.mock('@controller/lib/messaging/inbound-number', () => ({ resolveInbound: h.resolve }))
vi.mock('@controller/lib/outreach/inbound', () => ({ routeOutreachWhatsApp: h.outreach, routeOwnerOutreachReply: h.ownerOutreach }))

import { POST } from '@controller/app/api/(public)/webhooks/twilio/route'

const req = (fields: Record<string, string>) => new NextRequest('http://localhost/api/webhooks/twilio', { method: 'POST', headers: { 'x-twilio-signature': 'sig' }, body: new URLSearchParams(fields) })
const FIELDS = { From: 'whatsapp:+919876543210', To: 'whatsapp:+18722704479', Body: 'yes, link it', MessageSid: 'SM1' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'tok')
  h.validate.mockReturnValue(true)
  h.resolve.mockResolvedValue({ tenantId: null, audience: 'ecom', separateAdminNumber: false })
  h.ownerOutreach.mockResolvedValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/webhooks/twilio — owners on the ecom number', () => {
  it('offers the reply to the outreach side first, then the owner inbox keeps its copy', async () => {
    const res = await POST(req(FIELDS))
    expect(res.status).toBe(200)
    expect(h.ownerOutreach).toHaveBeenCalledWith({ from: 'whatsapp:+919876543210', text: 'yes, link it', providerMessageId: 'SM1', hasMedia: false, media: [], location: null })
    expect(h.ownerInbox).toHaveBeenCalledTimes(1)
    expect(h.ownerOutreach.mock.invocationCallOrder[0]).toBeLessThan(h.ownerInbox.mock.invocationCallOrder[0])
  })

  it('an owner with nothing waiting still reaches the inbox exactly as before', async () => {
    h.ownerOutreach.mockResolvedValue(false)
    await POST(req(FIELDS))
    expect(h.ownerInbox).toHaveBeenCalledWith(expect.objectContaining({ provider: 'twilio', providerSid: 'SM1', text: 'yes, link it' }))
  })

  it('never reaches the customer chat or the lead router', async () => {
    await POST(req(FIELDS))
    expect(h.customerInbound).not.toHaveBeenCalled()
    expect(h.outreach).not.toHaveBeenCalled()
  })
})
