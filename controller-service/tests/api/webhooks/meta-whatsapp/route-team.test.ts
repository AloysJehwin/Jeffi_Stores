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
const metaApp = vi.hoisted(() => ({ cfg: null as null | Record<string, string> }))
vi.mock('@/lib/catalog/meta', () => ({ findMetaConfig: async () => metaApp.cfg }))
vi.mock('@controller/lib/shared/messaging/delivery-status', () => ({ applyDeliveryStatus: vi.fn() }))
vi.mock('@controller/lib/admin-agent/whatsapp', () => ({ routeAdminWhatsApp: vi.fn() }))
vi.mock('@controller/lib/support/inbound', () => ({
  cloudMessageText: (m: any) => m.text?.body ?? m.image?.caption ?? '',
  cloudMessagePayloads: () => [],
  handleInboundWhatsApp: vi.fn(),
  handleWhatsAppEcho: vi.fn(),
  handleWhatsAppReaction: vi.fn(),
  importWhatsAppHistory: vi.fn(),
}))
const team = vi.hoisted(() => ({ handleTeamWhatsApp: vi.fn() }))
vi.mock('@controller/lib/team-whatsapp/inbound', () => team)

import { POST } from '@controller/app/api/(public)/webhooks/meta-whatsapp/route'
import { findMetaSender } from '@/lib/messaging/tenant-senders'
import { applyDeliveryStatus } from '@controller/lib/shared/messaging/delivery-status'
import { routeAdminWhatsApp } from '@controller/lib/admin-agent/whatsapp'
import { handleInboundWhatsApp, handleWhatsAppEcho, importWhatsAppHistory } from '@controller/lib/support/inbound'
import { query } from '@/lib/shared/db'

const SECRET = 'app-secret'
const SENDER = { tenantId: '00000000-0000-0000-0000-000000000000', sender: '+919800000001', audience: 'team', provider: 'meta', config: {}, meta: {}, status: 'active' } as any
const sign = (raw: string) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`
const post = (body: unknown) => {
  const raw = JSON.stringify(body)
  return new NextRequest('http://localhost/api/webhooks/meta-whatsapp', { method: 'POST', headers: { 'x-hub-signature-256': sign(raw) }, body: raw })
}
const payload = (field: string, value: object) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA1', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '919800000001', phone_number_id: 'PNID9' }, ...value } }] }],
})

beforeEach(() => {
  vi.resetAllMocks()
  metaApp.cfg = { appId: '1', appSecret: SECRET, source: 'platform' }
  vi.stubEnv('META_ES_CONFIG_ID', 'cfg')
  vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  vi.mocked(findMetaSender).mockResolvedValue(SENDER)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllEnvs())

describe('POST /api/webhooks/meta-whatsapp — the Team WhatsApp number', () => {
  it('a message lands in the Team WhatsApp inbox only; statuses still apply', async () => {
    const res = await POST(post(payload('messages', {
      contacts: [{ wa_id: '919800000002', profile: { name: 'Ravi' } }],
      statuses: [{ id: 'wamid.out', status: 'read' }],
      messages: [
        { id: 'wamid.1', from: '919800000002', timestamp: '1', type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption: 'my shop' } },
        { id: 'wamid.2', from: '919800000002', timestamp: '2', type: 'reaction', reaction: { message_id: 'wamid.out', emoji: 'x' } },
      ],
    })))
    expect(res.status).toBe(200)
    expect(applyDeliveryStatus).toHaveBeenCalledWith({ providerSid: 'wamid.out', status: 'read', provider: 'meta', error: null })
    expect(team.handleTeamWhatsApp).toHaveBeenCalledTimes(1)
    expect(team.handleTeamWhatsApp).toHaveBeenCalledWith({
      provider: 'meta',
      providerSid: 'wamid.1',
      from: '+919800000002',
      text: 'my shop',
      profileName: 'Ravi',
      media: [{ ref: 'MEDIA1', mime: 'image/jpeg', filename: null, kind: 'image' }],
      location: null,
      contacts: [],
    })
    expect(handleInboundWhatsApp).not.toHaveBeenCalled()
    expect(routeAdminWhatsApp).not.toHaveBeenCalled()
  })

  it('echoes and history from the team number never reach a store inbox', async () => {
    await POST(post(payload('smb_message_echoes', { message_echoes: [{ id: 'e1', from: '919800000001', to: '919800000002', timestamp: '1', type: 'text', text: { body: 'hi' } }] })))
    await POST(post(payload('history', { history: [] })))
    expect(handleWhatsAppEcho).not.toHaveBeenCalled()
    expect(importWhatsAppHistory).not.toHaveBeenCalled()
    expect(team.handleTeamWhatsApp).not.toHaveBeenCalled()
  })
})
