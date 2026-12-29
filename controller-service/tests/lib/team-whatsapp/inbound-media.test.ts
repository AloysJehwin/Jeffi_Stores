// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ route: vi.fn(async (_m: unknown) => true), cpQuery: vi.fn(async () => ({ rows: [{ id: 'conv-1', contact_id: 'c1' }] })) }))
vi.mock('@jeffi/i18n/load', () => ({ getTranslator: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.cpQuery }) }))
vi.mock('@controller/lib/outreach/inbound', () => ({ isOptOut: () => false, replyLanguage: () => 'en', routeOutreachWhatsApp: h.route }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ captureMode: () => false }))
vi.mock('@controller/lib/outreach/state', () => ({ InvalidTransitionError: class extends Error {}, transition: vi.fn() }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/wa-lines', () => ({ OPT_OUT_CONFIRMATION: {} }))
vi.mock('@controller/lib/team-whatsapp/store', () => ({
  contactByPhone: async () => ({ id: 'c1', name: 'Test Bakery' }),
  insertMessage: vi.fn(),
  phoneOf: (p: string) => p,
  seenProviderId: async () => false,
  settleMessage: vi.fn(),
}))
vi.mock('@controller/lib/team-whatsapp/timeline', () => ({ recordTimeline: vi.fn(async () => 'msg-1') }))

import { handleTeamWhatsApp } from '@controller/lib/team-whatsapp/inbound'

describe('handleTeamWhatsApp: a lead’s files on the team number', () => {
  it('passes each file, a shared place and contact cards to outreach', async () => {
    const place = { lat: 13.08, lng: 80.27, name: 'Test Bakery' }
    const cards = [{ name: 'Test Person', phones: ['+1 555 000 1111'] }]
    await handleTeamWhatsApp({
      provider: 'meta',
      providerSid: 'wamid.1',
      from: '+919876543210',
      text: 'our logo',
      media: [
        { ref: 'M1', mime: 'image/jpeg', kind: 'image' },
        { ref: 'M2', mime: 'application/pdf', filename: 'menu.pdf', kind: 'document' },
      ],
      location: place,
      contacts: cards,
    })
    expect(h.route).toHaveBeenCalledWith({
      from: '+919876543210',
      text: 'our logo',
      providerMessageId: 'wamid.1',
      hasMedia: true,
      audience: 'team',
      media: [
        { kind: 'image', mime: 'image/jpeg', ref: 'M1' },
        { kind: 'document', mime: 'application/pdf', ref: 'M2', name: 'menu.pdf' },
      ],
      location: place,
      contacts: cards,
    })
  })
})
