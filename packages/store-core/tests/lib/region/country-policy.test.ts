// @vitest-environment node
// The India-only lists name real scopes, once each, and a store with no country, or one we don't know, reads India.
import { describe, it, expect } from 'vitest'
import { ALL_SCOPE_KEYS } from '@/lib/auth/scopes'
import {
  INDIA_ONLY_CARRIERS, INDIA_ONLY_FLAGS, INDIA_ONLY_SCOPES, NOT_YET_INTL_SCOPES, isIndiaStore,
} from '@/lib/region/country-policy'

describe('country policy', () => {
  it('lists real scopes, each once and in one list only', () => {
    const known = new Set(ALL_SCOPE_KEYS)
    const listed = [...INDIA_ONLY_SCOPES, ...NOT_YET_INTL_SCOPES]
    for (const key of listed) expect(known.has(key), key).toBe(true)
    expect(new Set(listed).size).toBe(listed.length)
  })

  it('leaves the platform wallet open outside India', () => {
    expect(INDIA_ONLY_SCOPES).not.toContain('delhivery:read')
  })

  it('lists each switch and carrier once', () => {
    expect(new Set(INDIA_ONLY_FLAGS).size).toBe(INDIA_ONLY_FLAGS.length)
    expect(INDIA_ONLY_CARRIERS).toEqual(['delhivery', 'shiprocket'])
  })

  it('reads India for IN, no country, or a country it does not know', () => {
    for (const country of ['IN', ' in ', '', 'XX']) expect(isIndiaStore({ country }), country).toBe(true)
    expect(isIndiaStore({ country: undefined as unknown as string })).toBe(true)
    for (const country of ['DE', 'us', 'AE']) expect(isIndiaStore({ country }), country).toBe(false)
  })
})
