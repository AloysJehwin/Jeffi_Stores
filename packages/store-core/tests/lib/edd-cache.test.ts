import { vi, describe, it, expect, beforeEach } from 'vitest'

const mockFetch = vi.fn()
global.fetch = mockFetch

import { resolveEdd, invalidateEddCache } from '@/lib/shipping/edd-cache'

describe('edd-cache', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invalidateEddCache()
  })

  it('invalidateEddCache clears the cache without throwing', () => {
    expect(() => invalidateEddCache()).not.toThrow()
  })

  it('resolveEdd returns null when not logged in and fetch fails', async () => {
    mockFetch.mockRejectedValueOnce(new Error('network'))
    const result = await resolveEdd(false, 1, 0)
    expect(result).toBeNull()
  })

  it('resolveEdd fetches address then EDD when logged in', async () => {
    // First fetch: addresses
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ addresses: [{ is_default: true, postal_code: '492001' }] }),
    })
    // Second fetch: EDD
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ edd: '2026-07-25' }),
    })
    const result = await resolveEdd(true, 1, 0)
    expect(result).toBe('2026-07-25')
  })

  it('sends the default address country for a store abroad only', async () => {
    const reply = { ok: true, json: async () => ({ addresses: [{ is_default: true, postal_code: 'SW1A 1AA', country: 'GB' }], edd: '2026-07-25' }) }
    mockFetch.mockResolvedValue(reply)
    expect(await resolveEdd(true, 1, 0, undefined, true)).toBe('2026-07-25')
    expect(String(mockFetch.mock.calls[1][0])).toBe('/api/products/edd?pin=SW1A+1AA&country=GB&handlingDays=1')
    invalidateEddCache()
    mockFetch.mockClear()
    await resolveEdd(true, 1, 0)
    expect(String(mockFetch.mock.calls[1][0])).toBe('/api/products/edd?pin=SW1A+1AA&handlingDays=1')
  })
})
