import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ validate: vi.fn(), resolve: vi.fn(), team: vi.fn(), ownerInbox: vi.fn(), ownerOutreach: vi.fn(), outreach: vi.fn(), customerInbound: vi.fn(), admin: vi.fn() }))
vi.mock('twilio', () => ({ default: { validateRequest: h.validate } }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: vi.fn() }))
vi.mock('@controller/lib/support/inbound', () => ({ handleInboundWhatsApp: h.customerInbound }))
vi.mock('@controller/lib/owner-support/inbound', () => ({ handleOwnerWhatsApp: h.ownerInbox }))
vi.mock('@/lib/support/agent', () => ({ onCustomerMessage: vi.fn() }))
vi.mock('@controller/lib/admin-agent/whatsapp', () => ({ routeAdminWhatsApp: h.admin }))
vi.mock('@controller/lib/messaging/inbound-number', () => ({ resolveInbound: h.resolve }))
vi.mock('@controller/lib/outreach/inbound', () => ({ routeOutreachWhatsApp: h.outreach, routeOwnerOutreachReply: h.ownerOutreach }))
vi.mock('@controller/lib/team-whatsapp/inbound', () => ({ handleTeamWhatsApp: h.team }))

import { POST } from '@controller/app/api/(public)/webhooks/twilio/route'

const req = (fields: Record<string, string>) => new NextRequest('http://localhost/api/webhooks/twilio', { method: 'POST', headers: { 'x-twilio-signature': 'sig' }, body: new URLSearchParams(fields) })
const FIELDS = { From: 'whatsapp:+919800000002', To: 'whatsapp:+919800000001', Body: 'can we talk?', MessageSid: 'SM1', ProfileName: 'Ravi', NumMedia: '1', MediaUrl0: 'https://api.twilio.com/m/1', MediaContentType0: 'image/jpeg' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'tok')
  h.validate.mockReturnValue(true)
  h.resolve.mockResolvedValue({ tenantId: null, audience: 'team', separateAdminNumber: false })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/webhooks/twilio — the Team WhatsApp number', () => {
  it('lands in the Team WhatsApp inbox with its media refs', async () => {
    const res = await POST(req(FIELDS))
    expect(res.status).toBe(200)
    expect(h.team).toHaveBeenCalledWith({
      provider: 'twilio',
      providerSid: 'SM1',
      from: 'whatsapp:+919800000002',
      text: 'can we talk?',
      profileName: 'Ravi',
      media: [{ ref: 'https://api.twilio.com/m/1', mime: 'image/jpeg' }],
      location: null,
    })
  })

  it('reaches nothing else', async () => {
    await POST(req(FIELDS))
    expect(h.ownerInbox).not.toHaveBeenCalled()
    expect(h.ownerOutreach).not.toHaveBeenCalled()
    expect(h.outreach).not.toHaveBeenCalled()
    expect(h.admin).not.toHaveBeenCalled()
    expect(h.customerInbound).not.toHaveBeenCalled()
  })
})
