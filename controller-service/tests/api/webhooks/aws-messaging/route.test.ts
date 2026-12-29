import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  verify: vi.fn(),
  confirm: vi.fn(),
  apply: vi.fn(),
  lookup: vi.fn(),
  runWith: vi.fn(),
  inbound: vi.fn(),
  onCustomer: vi.fn(),
  adminRoute: vi.fn(),
  resolveInbound: vi.fn(),
  outreach: vi.fn(),
  ownerOutreach: vi.fn(),
  ownerInbound: vi.fn(),
  service: vi.fn(),
}))

vi.mock('@controller/lib/shared/messaging/sns', () => ({ verifySns: m.verify, confirmSnsSubscription: m.confirm }))
vi.mock('@controller/lib/shared/messaging/delivery-status', () => ({ applyDeliveryStatus: m.apply }))
vi.mock('@/lib/ecom/service-client', () => ({ callService: m.service }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: m.lookup }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: m.runWith }))
vi.mock('@controller/lib/support/inbound', () => ({ handleInboundWhatsApp: m.inbound }))
vi.mock('@controller/lib/owner-support/inbound', () => ({ handleOwnerWhatsApp: m.ownerInbound }))
vi.mock('@/lib/support/agent', () => ({ onCustomerMessage: m.onCustomer }))
vi.mock('@controller/lib/admin-agent/whatsapp', () => ({ routeAdminWhatsApp: m.adminRoute }))
vi.mock('@controller/lib/messaging/inbound-number', () => ({ resolveInbound: m.resolveInbound }))
vi.mock('@controller/lib/outreach/inbound', () => ({ routeOutreachWhatsApp: m.outreach, routeOwnerOutreachReply: m.ownerOutreach }))

import { POST } from '@controller/app/api/(public)/webhooks/aws-messaging/route'
import { POST as STATUS_POST } from '@controller/app/api/(public)/webhooks/aws-messaging/status/route'

const env = (message: unknown, over: Record<string, unknown> = {}) => ({ Type: 'Notification', Message: typeof message === 'string' ? message : JSON.stringify(message), ...over })
const req = (body: unknown, q = '') => new NextRequest(`https://x.test/api/webhooks/aws-messaging${q}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
const waEvent = (value: Record<string, unknown>) => ({ whatsAppWebhookEntry: JSON.stringify({ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '18722704479' }, ...value } }] }) })
const TEXT_MSG = { id: 'wamid.1', from: '919876543210', type: 'text', text: { body: 'hello' }, timestamp: '1' }

describe('POST /api/webhooks/aws-messaging', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.verify.mockResolvedValue(true)
    m.confirm.mockResolvedValue(true)
    m.runWith.mockImplementation((_ctx: unknown, fn: () => unknown) => fn())
    m.resolveInbound.mockResolvedValue({ tenantId: null, audience: 'customer', separateAdminNumber: false })
    m.adminRoute.mockResolvedValue(false)
    m.outreach.mockResolvedValue(false)
    m.inbound.mockResolvedValue({ session: { id: 's-1' }, message: { id: 'm-1' } })
  })

  it('400s malformed JSON and 403s a bad signature', async () => {
    expect((await POST(req('{nope'))).status).toBe(400)
    m.verify.mockResolvedValue(false)
    expect((await POST(req(env({})))).status).toBe(403)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('confirms an SNS subscription, 502 when confirmation fails', async () => {
    expect((await POST(req({ Type: 'SubscriptionConfirmation', SubscribeURL: 'u' }))).status).toBe(204)
    expect(m.confirm).toHaveBeenCalled()
    m.confirm.mockResolvedValue(false)
    expect((await POST(req({ Type: 'SubscriptionConfirmation' }))).status).toBe(502)
  })

  it('applies an SMS delivery status in the hinted tenant context', async () => {
    const ctx = { tenantId: 't-1' }
    m.lookup.mockResolvedValue(ctx)
    const res = await POST(req(env({ eventType: 'TEXT_DELIVERED', messageId: 'sms-1' }), '?t=t-1'))
    expect(res.status).toBe(204)
    expect(m.runWith).toHaveBeenCalledWith(ctx, expect.any(Function))
    expect(m.apply).toHaveBeenCalledWith({ providerSid: 'sms-1', status: 'delivered', provider: 'aws', error: null })
  })

  it("passes an SMS abroad on to messaging-service with Amazon's price, an Indian one not", async () => {
    m.service.mockResolvedValue({ status: 200, body: {} })
    const sms = { eventType: 'TEXT_DELIVERED', messageId: 'sms-1', isoCountryCode: 'IN', totalMessagePrice: 0.004, totalCarrierFee: 0 }
    expect((await POST(req(env(sms)))).status).toBe(204)
    expect(m.service).not.toHaveBeenCalled()
    expect((await POST(req(env({ ...sms, messageId: 'sms-2', isoCountryCode: 'DE', totalMessagePrice: 0.11 })))).status).toBe(204)
    expect(m.service).toHaveBeenCalledWith('messaging', expect.objectContaining({ slug: 'platform' }), '/messages/sms-event', {
      method: 'POST',
      internal: true,
      body: { message_id: 'sms-2', status: 'delivered', price: 0.11, carrier_fee: 0, reason: null },
    })
    // Amazon sends the event again while messaging-service can't take it.
    m.service.mockResolvedValue({ status: 500, body: '' })
    expect((await POST(req(env({ ...sms, isoCountryCode: 'DE' })))).status).toBe(503)
  })

  it('204s an unknown ?t= tenant without handling the event', async () => {
    m.lookup.mockResolvedValue(null)
    expect((await POST(req(env({ eventType: 'TEXT_DELIVERED', messageId: 'sms-1' }), '?t=ghost'))).status).toBe(204)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('applies WhatsApp statuses and routes an inbound text to support chat', async () => {
    const event = waEvent({ statuses: [{ id: 'wamid.0', status: 'read' }], messages: [TEXT_MSG], contacts: [{ wa_id: '919876543210', profile: { name: 'Priya' } }] })
    const res = await POST(req(env(event)))
    expect(res.status).toBe(204)
    expect(m.apply).toHaveBeenCalledWith({ providerSid: 'wamid.0', status: 'read', provider: 'aws', error: null })
    expect(m.inbound).toHaveBeenCalledWith(expect.objectContaining({ provider: 'aws', providerSid: 'wamid.1', from: '+919876543210', to: '+18722704479', text: 'hello', profileName: 'Priya' }))
    expect(m.onCustomer).toHaveBeenCalledWith({ id: 's-1' }, { id: 'm-1' }, expect.objectContaining({ phone: '919876543210' }))
  })

  it('sends messages to the admin agent first and stops when it handles them', async () => {
    m.adminRoute.mockResolvedValue(true)
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.adminRoute).toHaveBeenCalled()
    expect(m.inbound).not.toHaveBeenCalled()
  })

  it('an active outreach contact on the flagship number is handled there, before the admin agent and the shopper bot', async () => {
    m.outreach.mockResolvedValue(true)
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.outreach).toHaveBeenCalledWith(expect.objectContaining({ from: '+919876543210', text: 'hello', providerMessageId: 'wamid.1', hasMedia: false }))
    expect(m.adminRoute).not.toHaveBeenCalled()
    expect(m.inbound).not.toHaveBeenCalled()
    expect(m.onCustomer).not.toHaveBeenCalled()
  })

  it('a sender outreach does not know goes on to support chat', async () => {
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.outreach).toHaveBeenCalled()
    expect(m.inbound).toHaveBeenCalled()
  })

  it('hands outreach the photo with its kind, mime, media id and caption', async () => {
    m.outreach.mockResolvedValue(true)
    const photo = { id: 'wamid.2', from: '919876543210', type: 'image', image: { id: 'MEDIA-1', mime_type: 'image/jpeg', caption: 'Our shop front' }, timestamp: '1' }
    await POST(req(env(waEvent({ messages: [photo] }))))
    expect(m.outreach).toHaveBeenCalledWith({
      from: '+919876543210',
      text: 'Our shop front',
      providerMessageId: 'wamid.2',
      hasMedia: true,
      buttonId: null,
      media: [{ kind: 'image', mime: 'image/jpeg', ref: 'MEDIA-1', caption: 'Our shop front' }],
      location: null,
      contacts: [],
    })
  })

  it('hands outreach a shared place as its location, and a contact card as its contacts', async () => {
    m.outreach.mockResolvedValue(true)
    const place = { id: 'wamid.3', from: '919876543210', type: 'location', location: { latitude: 12.97, longitude: 77.59, name: 'Test Bakery', address: '1 Test Street' }, timestamp: '1' }
    await POST(req(env(waEvent({ messages: [place] }))))
    expect(m.outreach).toHaveBeenLastCalledWith(expect.objectContaining({ hasMedia: false, media: [], location: { lat: 12.97, lng: 77.59, name: 'Test Bakery', address: '1 Test Street' }, contacts: [] }))
    const card = { id: 'wamid.4', from: '919876543210', type: 'contacts', contacts: [{ name: { formatted_name: 'Test Person' }, phones: [{ phone: '+91 98765 00000' }] }], timestamp: '1' }
    await POST(req(env(waEvent({ messages: [card] }))))
    expect(m.outreach).toHaveBeenLastCalledWith(expect.objectContaining({ media: [], location: null, contacts: [{ name: 'Test Person', phones: ['+91 98765 00000'] }] }))
  })

  it("never consults outreach for a store's number or the ecom number", async () => {
    m.lookup.mockResolvedValue({ tenantId: 't-1' })
    m.resolveInbound.mockResolvedValue({ tenantId: 't-1', audience: 'customer', separateAdminNumber: false })
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    m.resolveInbound.mockResolvedValue({ tenantId: null, audience: 'ecom', separateAdminNumber: false })
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.outreach).not.toHaveBeenCalled()
    expect(m.inbound).toHaveBeenCalledTimes(1)
    expect(m.ownerInbound).toHaveBeenCalledTimes(1)
  })

  it("the ecom number goes to the controller's owner inbox, not the customer chat", async () => {
    m.resolveInbound.mockResolvedValue({ tenantId: null, audience: 'ecom', separateAdminNumber: false })
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.ownerInbound).toHaveBeenCalledWith(expect.objectContaining({ provider: 'aws', providerSid: TEXT_MSG.id }))
    expect(m.ownerInbound.mock.calls[0][0]).not.toHaveProperty('audience')
    expect(m.inbound).not.toHaveBeenCalled()
    expect(m.onCustomer).not.toHaveBeenCalled()
  })

  it('an owner the outreach side is waiting on is offered to it first, and the inbox still gets its copy', async () => {
    m.resolveInbound.mockResolvedValue({ tenantId: null, audience: 'ecom', separateAdminNumber: false })
    m.ownerOutreach.mockResolvedValue(true)
    await POST(req(env(waEvent({ messages: [TEXT_MSG] }))))
    expect(m.ownerOutreach).toHaveBeenCalledWith(expect.objectContaining({ from: '+919876543210', text: 'hello', providerMessageId: TEXT_MSG.id }))
    expect(m.ownerOutreach.mock.invocationCallOrder[0]).toBeLessThan(m.ownerInbound.mock.invocationCallOrder[0])
    expect(m.ownerInbound).toHaveBeenCalledTimes(1)
    expect(m.outreach).not.toHaveBeenCalled()
  })

  it('503s so SNS retries when handling throws', async () => {
    m.apply.mockRejectedValue(new Error('db down'))
    const res = await POST(req(env({ eventType: 'TEXT_DELIVERED', messageId: 'sms-1' })))
    expect(res.status).toBe(503)
  })

  it('the /status alias is the same handler', async () => {
    expect(STATUS_POST).toBe(POST)
  })
})
