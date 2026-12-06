import { describe, it, expect, vi } from 'vitest'

const shopperPolicies = vi.hoisted(() => vi.fn())
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperPolicies, shopperPolicyBySlug: vi.fn() }))

import { GET } from '@storefront/app/api/(public)/legal/route'

const call = (query = '') => GET(new Request(`http://localhost/api/legal${query}`))

describe('GET /api/legal', () => {
  it('lists listed policies with summary fields only', async () => {
    shopperPolicies.mockResolvedValue([
      { slug: 'privacy', title: 'Privacy', description: 'd', lastUpdated: '2026-01-01', body: 'secret body' },
      { slug: 'hidden', title: 'Hidden', description: 'x', lastUpdated: '2026-01-01', unlisted: true },
    ])
    const res = await call()
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600')
    expect(res.headers.get('vary')).toBe('Accept-Language, Cookie')
    expect(await res.json()).toEqual({
      policies: [{ slug: 'privacy', title: 'Privacy', description: 'd', lastUpdated: '2026-01-01' }],
    })
    expect(shopperPolicies).toHaveBeenCalledWith(null)
  })

  it('reads the policies in the asked language', async () => {
    shopperPolicies.mockResolvedValue([{ slug: 'privacy', title: 'गोपनीयता', description: 'd', lastUpdated: '2026-01-01' }])
    const body = await (await call('?locale=hi')).json()
    expect(shopperPolicies).toHaveBeenCalledWith('hi')
    expect(body.policies[0].title).toBe('गोपनीयता')
  })

  it('surfaces a loader failure', async () => {
    shopperPolicies.mockRejectedValue(new Error('db'))
    await expect(call()).rejects.toThrow('db')
  })
})
