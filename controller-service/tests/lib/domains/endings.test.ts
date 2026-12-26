import { describe, it, expect, vi } from 'vitest'

const registrar = vi.hoisted(() => ({
  live: false,
  checkAvailability: vi.fn(async () => 'AVAILABLE'),
  suggestions: vi.fn(async () => [{ domain: 'werkbank-berlin.fr', availability: 'AVAILABLE' }, { domain: 'werkbank-berlin.com', availability: 'AVAILABLE' }]),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@controller/lib/domains/providers', () => ({ domainProviders: async () => ({ registrar }), domainsLive: () => false, RegistrarError: class extends Error {} }))
vi.mock('@controller/lib/domains/pricing', async importOriginal => ({
  ...(await importOriginal<typeof import('@controller/lib/domains/pricing')>()),
  getDomainPricing: async () => ({ marginPct: 25, renewLeadDays: 35, renewCutoffDays: 3, tlds: ['com', 'fr', 'co.uk', 'de'] }),
  tldPrices: async () => new Map(['com', 'fr', 'co.uk', 'de'].map(tld => [tld, { tld, registrationUsd: 12, renewalUsd: 12 }])),
  quoteTld: async () => ({ priceInr: 1300, renewalPriceInr: 1300 }),
}))

import { searchDomains } from '@controller/lib/domains/orders'

describe('the domain endings on offer', () => {
  it('leaves out those whose registry wants more about the buyer, in results and suggestions', async () => {
    const r = await searchDomains('werkbank')
    expect(r.results.map(x => x.domain)).toEqual(['werkbank.com', 'werkbank.de'])
    expect(r.suggestions.map(x => x.domain)).toEqual(['werkbank-berlin.com'])
  })

  it('says so when the name is typed with one of them', async () => {
    expect((await searchDomains('werkbank.fr')).error).toBe("We can't register .fr names. Try .com, .de.")
  })
})
