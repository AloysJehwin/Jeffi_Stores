import { describe, it, expect } from 'vitest'
import { ebayFindings } from '@/lib/marketplace/ebay/alerts'

const now = Date.parse('2026-12-26T00:00:00Z')
const ends = (days: number) => ({ refresh_token: 'r', refresh_token_expires_at: new Date(now + days * 86400_000).toISOString() })

describe('eBay alerts', () => {
  it('reminds from 30 days before the sign-in ends, and says when it has ended', () => {
    expect(ebayFindings({ fields: ends(45), now })).toEqual([])
    const [soon] = ebayFindings({ fields: ends(30), now })
    expect(soon).toMatchObject({ rule: 'ebay_sign_in', severity: 'warning', title: 'The eBay sign-in ends on 2027-01-25' })
    expect(ebayFindings({ fields: ends(20), now })[0].key).not.toBe(soon.key)
    expect(ebayFindings({ fields: ends(-1), now })[0]).toMatchObject({ key: 'ebay_sign_in:ended', severity: 'critical' })
  })

  it('warns when a tenth of the selling limit is left', () => {
    const limit = { quantity: 100, amount: 5000, currency: 'USD' }
    expect(ebayFindings({ fields: ends(400), limit, left: { quantity: 40, amount: 2000 }, now })).toEqual([])
    const [low] = ebayFindings({ fields: ends(400), limit, left: { quantity: 8, amount: 2000 }, now })
    expect(low).toMatchObject({ rule: 'ebay_selling_limit', severity: 'warning', message: expect.stringContaining('8 items and 2000.00 USD left') })
    expect(ebayFindings({ fields: ends(400), limit, left: { quantity: 0, amount: 0 }, now })[0].severity).toBe('critical')
  })
})
