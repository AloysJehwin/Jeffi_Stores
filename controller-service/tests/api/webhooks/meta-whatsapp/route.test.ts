import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'crypto'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({
  PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000',
  findMetaSender: vi.fn(),
  hasOwnAudienceSender: vi.fn(),
  updateSenderMeta: vi.fn(),
}))
vi.mock('@/lib/support/wa-ai', () => ({ onInboxMessage: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ editMessageByProviderSid: vi.fn(), revokeMessageByProviderSid: vi.fn() }))
// The platform Meta app (never a raw META_APP_ID): its secret signs the webhook.
const metaApp = vi.hoisted(() => ({ cfg: null as null | Record<string, string> }))
vi.mock('@/lib/catalog/meta', () => ({ findMetaConfig: async () => metaApp.cfg }))
vi.mock('@controller/lib/shared/messaging/delivery-status', () => ({ applyDeliveryStatus: vi.fn() }))
vi.mock('@controller/lib/admin-agent/whatsapp', () => ({ routeAdminWhatsApp: vi.fn() }))
vi.mock('@controller/lib/support/inbound', () => ({
  cloudMessageText: (m: any) => m.text?.body ?? '',
  cloudMessagePayloads: (m: any) => (m.type === 'location' ? [{ type: 'location', lat: m.location.latitude, lng: m.location.longitude, name: m.location.name ?? null, address: m.location.address ?? null }] : []),
  handleInboundWhatsApp: vi.fn(),
  handleWhatsAppEcho: vi.fn(),
  handleWhatsAppReaction: vi.fn(),
  importWhatsAppHistory: vi.fn(),
}))

import { GET, POST } from '@controller/app/api/(public)/webhooks/meta-whatsapp/route'
import { findMetaSender, hasOwnAudienceSender } from '@/lib/messaging/tenant-senders'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { onInboxMessage } from '@/lib/support/wa-ai'
import { editMessageByProviderSid, revokeMessageByProviderSid } from '@/lib/support/messages'
import { applyDeliveryStatus } from '@controller/lib/shared/messaging/delivery-status'
import { routeAdminWhatsApp } from '@controller/lib/admin-agent/whatsapp'
import { handleInboundWhatsApp, handleWhatsAppEcho, handleWhatsAppReaction } from '@controller/lib/support/inbound'
import { query } from '@/lib/shared/db'

const SECRET = 'app-secret'
const STORE = '11111111-1111-1111-1111-111111111111'
const SESSION = { id: 'sess-1' } as any
const MESSAGE = { id: 'm1' } as any
const SENDER = { tenantId: STORE, sender: '+919800000000', audience: 'customer', provider: 'meta', config: {}, meta: {}, status: 'active' } as any

const sign = (raw: string) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`
function post(body: unknown, sig?: string) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  return new NextRequest('http://localhost/api/webhooks/meta-whatsapp', { method: 'POST', headers: { 'x-hub-signature-256': sig ?? sign(raw) }, body: raw })
}
const payload = (change: unknown) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA1', changes: [change] }] })
const messagesChange = (value: object) => ({ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '919800000000', phone_number_id: 'PNID1' }, ...value } })

beforeEach(() => {
  vi.resetAllMocks()
  metaApp.cfg = { appId: '1590445405336310', appSecret: SECRET, source: 'platform' }
  vi.stubEnv('META_ES_CONFIG_ID', 'cfg')
  vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', 'verify-me')
  vi.mocked(findMetaSender).mockResolvedValue(SENDER)
  vi.mocked(hasOwnAudienceSender).mockResolvedValue(false)
  vi.mocked(lookupTenantContextById).mockResolvedValue({ tenantId: STORE } as any)
  vi.mocked(runWithTenantContext).mockImplementation((_c, fn) => fn())
  vi.mocked(routeAdminWhatsApp).mockResolvedValue(false)
  vi.mocked(handleInboundWhatsApp).mockResolvedValue({ session: SESSION, message: MESSAGE })
  vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllEnvs())

const verify = (q: string) => GET(new NextRequest(`http://localhost/api/webhooks/meta-whatsapp?${q}`))

describe('GET /api/webhooks/meta-whatsapp', () => {
  it('echoes the challenge for the right token', async () => {
    const res = await verify('hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/plain')
    expect(await res.text()).toBe('12345')
  })
  it('403 for a wrong token or mode', async () => {
    expect((await verify('hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1')).status).toBe(403)
    expect((await verify('hub.mode=unsubscribe&hub.verify_token=verify-me&hub.challenge=1')).status).toBe(403)
  })
  it('404 when the verify token is not configured', async () => {
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', '')
    expect((await verify('hub.mode=subscribe&hub.verify_token=&hub.challenge=1')).status).toBe(404)
  })
})

describe('POST /api/webhooks/meta-whatsapp', () => {
  it('503 without the platform app, 403 on a bad signature', async () => {
    expect((await POST(post(payload({ field: 'x', value: {} }), 'sha256=00'))).status).toBe(403)
    metaApp.cfg = null
    expect((await POST(post({}))).status).toBe(503)
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
  })

  it('ignores other objects', async () => {
    const res = await POST(post({ object: 'page', entry: [] }))
    expect(res.status).toBe(200)
    expect(findMetaSender).not.toHaveBeenCalled()
  })

  it("a customer message runs in the number's store: support chat, then the inbox AI", async () => {
    const res = await POST(post(payload(messagesChange({
      contacts: [{ wa_id: '919876543210', profile: { name: 'Ravi' } }],
      messages: [{ id: 'wamid.1', from: '919876543210', timestamp: '1700000000', type: 'text', text: { body: 'price of the 13mm ring?' }, context: { id: 'wamid.q' } }],
    }))))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(findMetaSender).toHaveBeenCalledWith({ phoneNumberId: 'PNID1', wabaId: null })
    expect(lookupTenantContextById).toHaveBeenCalledWith(STORE)
    expect(handleInboundWhatsApp).toHaveBeenCalledWith({ provider: 'meta', providerSid: 'wamid.1', from: '+919876543210', to: '+919800000000', text: 'price of the 13mm ring?', profileName: 'Ravi', media: [], audience: 'customer', replyToSid: 'wamid.q', payloads: [] })
    expect(onInboxMessage).toHaveBeenCalledWith(SESSION, MESSAGE, { repliedToSid: 'wamid.q', phone: '+919876543210', provider: 'meta' })
  })

  it('an image goes in as media; reactions are not stored as messages; staff messages stop at the assistant', async () => {
    await POST(post(payload(messagesChange({
      messages: [
        { id: 'w1', from: '919876543210', timestamp: '1', type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg' } },
        { id: 'w2', from: '919876543210', timestamp: '2', type: 'reaction', reaction: { message_id: 'wamid.out', emoji: 'x' } },
      ],
    }))))
    expect(handleInboundWhatsApp).toHaveBeenCalledTimes(1)
    expect(vi.mocked(handleInboundWhatsApp).mock.calls[0][0].media).toEqual([{ ref: 'MEDIA1', mime: 'image/jpeg', filename: null, kind: 'image' }])

    vi.mocked(handleInboundWhatsApp).mockClear()
    vi.mocked(routeAdminWhatsApp).mockResolvedValue(true)
    await POST(post(payload(messagesChange({ messages: [{ id: 'w3', from: '919800011111', timestamp: '3', type: 'text', text: { body: 'orders today' } }] }))))
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
    expect(onInboxMessage).toHaveBeenCalledTimes(1)
  })

  it('a status updates the message ticks', async () => {
    await POST(post(payload(messagesChange({ statuses: [{ id: 'wamid.out', status: 'read', recipient_id: '919876543210' }, { id: 'wamid.bad', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] }] }))))
    expect(applyDeliveryStatus).toHaveBeenCalledWith({ providerSid: 'wamid.out', status: 'read', provider: 'meta', error: null })
    expect(applyDeliveryStatus).toHaveBeenCalledWith({ providerSid: 'wamid.bad', status: 'failed', provider: 'meta', error: 'More than 24 hours have passed since the customer last wrote, so only an approved template can be sent.' })
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
  })

  it('an echo from the WhatsApp Business app is stored as staff-from-phone', async () => {
    await POST(post(payload({ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'PNID1' }, message_echoes: [{ id: 'wamid.e', from: '919800000000', to: '919876543210', timestamp: '1700000001', type: 'text', text: { body: 'on its way' } }] } })))
    expect(handleWhatsAppEcho).toHaveBeenCalledWith({ providerSid: 'wamid.e', to: '919876543210', text: 'on its way', media: [], timestamp: '1700000001', replyToSid: null, payloads: [] })
  })

  it('a customer reaction updates the target message', async () => {
    await POST(post(payload(messagesChange({ messages: [{ id: 'wamid.r', from: '919876543210', timestamp: '5', type: 'reaction', reaction: { message_id: 'wamid.out', emoji: '\u{1F44D}' } }] }))))
    expect(handleWhatsAppReaction).toHaveBeenCalledWith({ targetSid: 'wamid.out', emoji: '\u{1F44D}', side: 'customer' })
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
  })

  it('a reaction echo from the business app sets the business side', async () => {
    await POST(post(payload({ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'PNID1' }, message_echoes: [{ id: 'wamid.re', from: '919800000000', to: '919876543210', timestamp: '6', type: 'reaction', reaction: { message_id: 'wamid.in', emoji: '\u2764' } }] } })))
    expect(handleWhatsAppReaction).toHaveBeenCalledWith({ targetSid: 'wamid.in', emoji: '\u2764', side: 'business' })
    expect(handleWhatsAppEcho).not.toHaveBeenCalled()
  })

  it('a swipe-reply passes context.id and a location passes a LocationPayload', async () => {
    await POST(post(payload(messagesChange({
      messages: [{ id: 'wamid.loc', from: '919876543210', timestamp: '7', type: 'location', location: { latitude: 12.9, longitude: 77.6, name: 'Shop', address: 'MG Road' }, context: { id: 'wamid.prev' } }],
    }))))
    const arg = vi.mocked(handleInboundWhatsApp).mock.calls[0][0]
    expect(arg.replyToSid).toBe('wamid.prev')
    expect(arg.payloads).toEqual([{ type: 'location', lat: 12.9, lng: 77.6, name: 'Shop', address: 'MG Road' }])
  })

  it('a template status update changes the store\'s template row', async () => {
    await POST(post(payload({ field: 'message_template_status_update', value: { event: 'REJECTED', message_template_id: 55, message_template_name: 'invoice_document', reason: 'INVALID_FORMAT' } })))
    expect(findMetaSender).toHaveBeenCalledWith({ wabaId: 'WABA1' })
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE wa_meta_templates'), [ '55', 'invoice_document', 'rejected', 'INVALID_FORMAT' ])
  })

  it('a template category update changes the stored category', async () => {
    await POST(post(payload({ field: 'template_category_update', value: { message_template_id: 55, message_template_name: 'invoice_document', previous_category: 'UTILITY', new_category: 'marketing' } })))
    expect(query).toHaveBeenCalledWith(expect.stringContaining('SET category'), ['55', 'invoice_document', 'MARKETING'])
  })

  it('an edit updates the original message; a delete revokes it; neither is stored as a message', async () => {
    await POST(post(payload(messagesChange({ messages: [
      { id: 'e1', from: '919876543210', timestamp: '1700000000', type: 'edit', edit: { original_message_id: 'wamid.orig', message: { type: 'text', text: { body: 'new words' } } } },
      { id: 'r1', from: '919876543210', timestamp: '1700000100', type: 'revoke', revoke: { original_message_id: 'wamid.gone' } },
      { id: 'e2', from: '919876543210', timestamp: '1700000200', type: 'edit', context: { id: 'wamid.ctx' }, edit: { message: { type: 'text', text: { body: 'via context' } } } },
    ] }))))
    expect(editMessageByProviderSid).toHaveBeenCalledWith('wamid.orig', 'new words', new Date(1700000000_000).toISOString())
    expect(editMessageByProviderSid).toHaveBeenCalledWith('wamid.ctx', 'via context', new Date(1700000200_000).toISOString())
    expect(revokeMessageByProviderSid).toHaveBeenCalledWith('wamid.gone', new Date(1700000100_000).toISOString())
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
  })

  it('an echo that is an edit or delete is routed the same way', async () => {
    await POST(post(payload({ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'PNID1' }, message_echoes: [
      { id: 'x1', from: '919800000000', to: '919876543210', timestamp: '1700000000', type: 'revoke', revoke: { original_message_id: 'wamid.out' } },
    ] } })))
    expect(revokeMessageByProviderSid).toHaveBeenCalledWith('wamid.out', expect.any(String))
    expect(handleWhatsAppEcho).not.toHaveBeenCalled()
  })

  it('answers 200 for an unknown number or a failing change', async () => {
    vi.mocked(findMetaSender).mockResolvedValue(null)
    expect((await POST(post(payload(messagesChange({ messages: [{ id: 'w', from: '1', timestamp: '1', type: 'text', text: { body: 'x' } }] }))))).status).toBe(200)
    vi.mocked(findMetaSender).mockResolvedValue(SENDER)
    vi.mocked(handleInboundWhatsApp).mockRejectedValue(new Error('db down'))
    expect((await POST(post(payload(messagesChange({ messages: [{ id: 'w', from: '919876543210', timestamp: '1', type: 'text', text: { body: 'x' } }] }))))).status).toBe(200)
  })
})
