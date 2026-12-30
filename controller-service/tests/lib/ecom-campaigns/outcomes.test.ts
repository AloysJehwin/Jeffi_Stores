import { afterEach, describe, expect, it, vi } from 'vitest'

const q = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/ecom-campaigns/suppression', () => ({ pool: () => ({ query: q }) }))

import { broughtBy, readOutcomes, tally, type OutcomeRow } from '@controller/lib/ecom-campaigns/outcomes'
import { linkMark, MARK_RE, withUtm } from '@controller/lib/ecom-campaigns/tracking'

const row = (over: Partial<OutcomeRow>): OutcomeRow => ({ campaign_id: 'c1', step: 0, what: 'signed_up', who: 'o1', clicked: false, inr: 0, ...over })

afterEach(() => {
  vi.restoreAllMocks()
  q.mockReset()
})

describe('what campaigns brought', () => {
  it('adds up apart by click, and counts whoever two campaigns reached once in the total', () => {
    const rows = [
      row({ who: 'o1', clicked: true }), row({ who: 'o2' }),
      row({ what: 'back', who: 'o3' }), row({ what: 'back', who: 'o3', campaign_id: 'c2', clicked: true }),
      row({ what: 'paid', who: 't1', inr: 2654, clicked: true }), row({ what: 'paid', who: 't2', inr: 1000 }),
    ]
    expect(tally(rows)).toEqual({
      signed_up: { click: 1, sent: 1 }, started: { click: 0, sent: 0 }, paid: { click: 1, sent: 1 }, back: { click: 1, sent: 0 }, took: { click: 0, sent: 0 }, used: { click: 0, sent: 0 }, monthly: { click: 2654, sent: 1000 },
    })
    expect(broughtBy(rows, 'c1')!.back).toEqual({ click: 0, sent: 1 })
    expect(broughtBy(rows, 'c3')!.signed_up).toEqual({ click: 0, sent: 0 })
  })

  it('leaves the lists open when it cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    q.mockRejectedValue(new Error('down'))
    expect(await readOutcomes()).toBeNull()
    expect(broughtBy(null, 'c1')).toBeNull()
  })

  it('marks a link with its campaign and step', () => {
    const mark = linkMark('4a1c73a5-536e-4adf-88c9-b5a9a5c21a6a', 1)
    expect(mark).toMatch(MARK_RE)
    expect(new URL(withUtm('https://shop.example/x', 'Offer', 'email', mark)).searchParams.get('utm_content')).toBe('4a1c73a5.2')
    expect(withUtm('https://shop.example/x?utm_source=other', 'Offer', 'email', mark)).not.toContain('utm_content')
  })
})
