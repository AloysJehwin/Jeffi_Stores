import { describe, it, expect, vi } from 'vitest'

const shopperPolicyBySlug = vi.hoisted(() => vi.fn())
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperPolicies: vi.fn(), shopperPolicyBySlug }))

import { GET } from '@storefront/app/api/(public)/legal/[slug]/route'

const call = (slug: string, query = '') => GET(new Request(`http://localhost/api/legal/${slug}${query}`), { params: Promise.resolve({ slug }) })

describe('GET /api/legal/[slug]', () => {
  it('returns the policy', async () => {
    shopperPolicyBySlug.mockResolvedValue({ slug: 'terms', title: 'Terms' })
    const res = await call('terms')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600')
    expect(res.headers.get('vary')).toBe('Accept-Language, Cookie')
    expect(await res.json()).toEqual({ policy: { slug: 'terms', title: 'Terms' } })
    expect(shopperPolicyBySlug).toHaveBeenCalledWith('terms', null)
  })

  it('passes ?locale= through', async () => {
    shopperPolicyBySlug.mockResolvedValue({ slug: 'terms', title: 'நிபந்தனைகள்' })
    expect(await (await call('terms', '?locale=ta')).json()).toEqual({ policy: { slug: 'terms', title: 'நிபந்தனைகள்' } })
    expect(shopperPolicyBySlug).toHaveBeenCalledWith('terms', 'ta')
  })

  it('404s for an unknown slug', async () => {
    shopperPolicyBySlug.mockResolvedValue(null)
    const res = await call('nope')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})
