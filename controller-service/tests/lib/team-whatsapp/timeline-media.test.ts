// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ currentRunLog: () => null }))
vi.mock('@controller/lib/team-whatsapp/store', () => ({ contactByPhone: async () => null, hasTeamNumber: async () => true, phoneOf: (p: string) => p, WINDOW_HOURS: 24 }))

import { mirrorOutreachInbound } from '@controller/lib/team-whatsapp/timeline'
import type { ReplyMedia } from '@controller/lib/outreach/reply-media'

const LEAD = { id: '11111111-1111-4111-8111-111111111111', phone: '+919876543210', kind: 'lead', business_name: 'Test Bakery' }
const OUT_ID = '22222222-2222-4222-8222-222222222222'
const F1 = '33333333-3333-4333-8333-333333333333'
const F2 = '44444444-4444-4444-8444-444444444444'

// Each team_wa_messages insert: kind, body, media, provider id and outreach id.
const inserts = () =>
  h.query.mock.calls
    .filter(c => String(c[0]).includes('INSERT INTO team_wa_messages'))
    .map(c => ({ kind: c[1][2], body: c[1][4], media: c[1][6] ? JSON.parse(c[1][6]) : null, providerId: c[1][8], outreachId: c[1][16] }))

beforeEach(() => {
  h.query.mockReset()
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes('INSERT INTO team_wa_conversations')) return { rows: [{ id: 'conv-1' }] }
    if (sql.includes('INSERT INTO team_wa_messages')) return { rows: [{ id: 'msg-1' }] }
    return { rows: [] }
  })
})

describe('mirrorOutreachInbound: files a lead sent another number', () => {
  it('one media row per kept file, read from our copy; the words go with the first', async () => {
    const media: ReplyMedia[] = [
      { kind: 'image', mime: 'image/jpeg', url: `/m/${F1}`, name: 'photo-1.jpg', size: 2048, kept: true, fileId: F1 },
      { kind: 'voice', mime: 'audio/ogg', url: `/m/${F2}`, name: 'voice-1.ogg', size: 512, kept: true, fileId: F2 },
    ]
    await mirrorOutreachInbound(LEAD, { outreachMessageId: OUT_ID, text: 'our logo', providerMessageId: 'wamid.9', hasMedia: true, media })
    expect(inserts()).toEqual([
      { kind: 'media', body: 'our logo', media: { kind: 'image', mime: 'image/jpeg', name: 'photo-1.jpg', size: 2048, ref: `drive:${F1}` }, providerId: 'wamid.9', outreachId: OUT_ID },
      { kind: 'media', body: null, media: { kind: 'audio', mime: 'audio/ogg', name: 'voice-1.ogg', size: 512, ref: `drive:${F2}` }, providerId: 'wamid.9:1', outreachId: null },
    ])
  })

  it('nothing kept: the old text row with [attachment]', async () => {
    const media: ReplyMedia[] = [{ kind: 'video', mime: 'video/mp4', url: '', kept: false, error: 'too large' }]
    await mirrorOutreachInbound(LEAD, { outreachMessageId: OUT_ID, text: '', providerMessageId: 'wamid.10', hasMedia: true, media })
    expect(inserts()).toEqual([{ kind: 'text', body: '[attachment]', media: null, providerId: 'wamid.10', outreachId: OUT_ID }])
  })
})
