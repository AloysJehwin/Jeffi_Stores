import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ createClaimToken: vi.fn() }))
vi.mock('@controller/lib/outreach/claim', () => ({ createClaimToken: h.createClaimToken }))

import { dashboardLink } from '@controller/lib/outreach/dashboard-link'

describe('dashboardLink', () => {
  beforeEach(() => h.createClaimToken.mockReset())

  it('is the claim link of their site for now, and null when there is none', async () => {
    h.createClaimToken.mockResolvedValue({ token: 'TOK', expiresAt: 'x', url: 'https://ecom.example/claim/TOK' })
    expect(await dashboardLink({ id: 'c1', phone: '' })).toBe('https://ecom.example/claim/TOK')
    expect(h.createClaimToken).toHaveBeenCalledWith('c1')
    h.createClaimToken.mockResolvedValue(null)
    expect(await dashboardLink({ id: 'c1', phone: '' })).toBeNull()
  })
})
