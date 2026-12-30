import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), sendDirect: vi.fn(), setStatus: vi.fn(), getStoreRegion: vi.fn(), order: [] as string[] }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://shop' }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendSupportReplyWhatsApp: vi.fn(), sendWhatsAppDirect: m.sendDirect }))
vi.mock('@/lib/drive/files', () => ({ getFileRow: vi.fn(async () => ({ mime_type: 'image/png', name: 'a.png' })), signFile: vi.fn(async () => 'https://u'), s3Location: () => null }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: async () => ({ name: 'meta' }) }))
vi.mock('@/lib/support/messages', () => ({ setMessageStatus: m.setStatus }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.getStoreRegion }))

import { payloadText, relayToWhatsApp } from '@/lib/support/whatsapp'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

beforeEach(() => {
  vi.clearAllMocks()
  m.order.length = 0
  m.getStoreRegion.mockResolvedValue(INDIA_REGION)
  m.query.mockImplementation(async (sql: string) => { m.order.push(sql.includes('support_message_parts') ? 'part' : 'msg') })
  m.queryOne.mockImplementation(async (sql: string) => {
    if (sql.includes('wa_window_expires_at')) return { wa_window_expires_at: new Date(Date.now() + 3600_000).toISOString(), wa_audience: 'customer' }
    if (sql.includes('drive_file_id')) return { drive_file_id: 'f1' }
    return null
  })
  m.sendDirect.mockImplementation(async (p: any) => { m.order.push(p.media ? 'send-media' : 'send-text'); return p.media ? 'wamid.media' : 'wamid.text' })
})

const session = { id: 's1', contact_phone: '+919800000000' } as any
const msg = { id: 'm1', payloads: [], attachments: [{ id: 'a1' }] } as any

describe('relayToWhatsApp parts', () => {
  it('stores each wamid right after it returns, before the next send', async () => {
    await relayToWhatsApp(session, msg, 'hello')
    expect(m.order).toEqual(['send-text', 'part', 'msg', 'send-media', 'part'])
    const msgUpdate = m.query.mock.calls.find(c => String(c[0]).includes('UPDATE support_messages'))!
    expect(msgUpdate[1]).toEqual(['m1', 'meta', 'wamid.text'])
    const parts = m.query.mock.calls.filter(c => String(c[0]).includes('support_message_parts')).map(c => c[1])
    expect(parts).toEqual([['wamid.text', 'm1', 0], ['wamid.media', 'm1', 1]])
    expect(m.setStatus).toHaveBeenCalledWith('m1', 'sent')
  })

  it('marks the message failed when a part fails but keeps the sent parts', async () => {
    m.sendDirect.mockImplementation(async (p: any) => (p.media ? null : 'wamid.text'))
    await relayToWhatsApp(session, msg, 'hello')
    expect(m.setStatus).toHaveBeenLastCalledWith('m1', 'failed', expect.stringContaining('a.png'))
    expect(m.query.mock.calls.some(c => String(c[0]).includes('support_message_parts'))).toBe(true)
  })
})

describe('an order card as text', () => {
  const card = [{ type: 'orders' as const, orders: [{ id: 'o1', number: '1234', status: 'out_for_delivery', total: 1234.5, placedAt: '2026-12-24T10:00:00Z', tracking: '0034' }] }]

  it("keeps India's rupees and its AWB", async () => {
    expect(await payloadText(card)).toBe('• #1234: out for delivery · ₹1,235 · AWB 0034')
  })

  it("reads in the store's currency abroad, with a tracking number", async () => {
    m.getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(await payloadText(card)).toBe('• #1234: out for delivery · €1,234.50 · Tracking number 0034')
  })
})
