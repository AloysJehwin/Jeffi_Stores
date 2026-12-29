import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ createClaimToken: vi.fn(), page: vi.fn(async (_o: { phone: string; next?: string }) => 'https://ecom.example/signin?k=abc') }))
vi.mock('@controller/lib/outreach/claim', () => ({ createClaimToken: h.createClaimToken }))
vi.mock('@controller/lib/ecom/sign-in-link', () => ({ ownerSignInPage: h.page }))

import { dashboardLink } from '@controller/lib/outreach/dashboard-link'

describe('dashboardLink', () => {
  beforeEach(() => vi.clearAllMocks())

  it('is the sign-in that knows their number and lands on the claim of their site', async () => {
    h.createClaimToken.mockResolvedValue({ token: 'TOK', expiresAt: 'x', url: 'https://ecom.example/claim/TOK' })
    expect(await dashboardLink({ id: 'c1', phone: '+919876543210' })).toBe('https://ecom.example/signin?k=abc')
    expect(h.createClaimToken).toHaveBeenCalledWith('c1')
    expect(h.page).toHaveBeenCalledWith({ phone: '+919876543210', next: '/claim/TOK' })
  })

  it('is null when there is no site or it is claimed', async () => {
    h.createClaimToken.mockResolvedValue(null)
    expect(await dashboardLink({ id: 'c1', phone: '+919876543210' })).toBeNull()
    expect(h.page).not.toHaveBeenCalled()
  })
})
