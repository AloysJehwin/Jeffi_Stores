import { describe, expect, it, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))

import type { ChannelCounts } from '@controller/lib/outreach/kpis/load'
import { channelCards, usesChannel, type ChannelCard } from '@controller/lib/outreach/kpis/report'

const NO_MESSAGES = { sent: 0, failed: 0, delivered: 0, read: 0, reached: 0, replied: 0, converted: 0 }
const counts = (showcase: Partial<ChannelCounts['showcase']> = {}): ChannelCounts => ({
  whatsapp: NO_MESSAGES,
  sms: NO_MESSAGES,
  email: { sent: 0, failed: 0, reached: 0, converted: 0 },
  optedOut: { whatsapp: 0, calls: 0 },
  showcase: { previews: 0, previewContacts: 0, previewOpens: null, published: 0, visits: 0, enquiries: 0, ...showcase },
  signups: { claimed: 2, paid: 1, transferred: 0 },
})
const opens = (cards: ChannelCard[]) => cards.find(c => c.channel === 'showcase')!.metrics.find(m => m.id === 'previewOpens')
const profile = { calls: true, whatsapp: false, sms: false, email: false, showcase: false, waits: false }

describe('channelCards', () => {
  it('counts preview opens out of the contacts sent a preview, and none while opens are not recorded', () => {
    expect(opens(channelCards(counts({ previewContacts: 8, previewOpens: 3 }), counts({ previewOpens: 1 })))).toEqual({ id: 'previewOpens', value: 3, prev: 1, base: 8 })
    expect(opens(channelCards(counts({ previewContacts: 8 }), counts()))).toEqual({ id: 'previewOpens', value: null, prev: null, base: 8 })
  })
})

describe('usesChannel', () => {
  const cards = channelCards(counts(), counts())
  const card = (id: ChannelCard['channel']) => cards.find(c => c.channel === id)!

  it("keeps the channels the workflow's steps use and drops sign-ups, which its results show", () => {
    expect(cards.filter(c => usesChannel({ ...profile, whatsapp: true }, c)).map(c => c.channel)).toEqual(['whatsapp'])
    expect(usesChannel({ ...profile, showcase: true }, card('signups'))).toBe(false)
  })

  it('keeps a channel an older version used while it still has numbers', () => {
    const used = channelCards({ ...counts(), sms: { ...NO_MESSAGES, sent: 0 } }, { ...counts(), sms: { ...NO_MESSAGES, sent: 4 } })
    expect(usesChannel(profile, used.find(c => c.channel === 'sms')!)).toBe(true)
    expect(usesChannel(profile, card('sms'))).toBe(false)
  })
})
