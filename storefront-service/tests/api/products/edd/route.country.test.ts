import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: vi.fn(async () => ({})) }))
vi.mock('@/lib/shipping/edd-resolve', () => ({ resolveCheckoutEdd: vi.fn(async () => '2026-12-10') }))

import { GET } from '@storefront/app/api/(public)/products/edd/route'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/products/edd?${qs}`))
const countrySent = () => vi.mocked(resolveCheckoutEdd).mock.calls.at(-1)?.[0].country

// Abroad the pages send the address's country so its zone dates it; only a two-letter code reaches the resolver.
describe('GET /api/products/edd country', () => {
  beforeEach(() => {
    vi.mocked(resolveCheckoutEdd).mockClear()
  })

  it('passes a country code on, upper-cased', async () => {
    expect(await (await get('pin=75001&country=fr')).json()).toEqual({ edd: '2026-12-10' })
    expect(countrySent()).toBe('FR')
    await get('pin=75001&country=FR')
    expect(countrySent()).toBe('FR')
  })

  it('drops anything else', async () => {
    for (const qs of ['pin=600001', 'pin=75001&country=France', 'pin=75001&country=F', 'pin=75001&country=ZZ', 'pin=75001&country=%3Cb%3E', 'pin=75001&country=']) {
      await get(qs)
      expect(countrySent()).toBeUndefined()
    }
  })
})
