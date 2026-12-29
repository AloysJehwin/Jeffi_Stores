// @vitest-environment node
// The India-only lists name real scopes, once each, and a store with no country, or one we don't know, reads India.
import { describe, it, expect } from 'vitest'
import { ALL_SCOPE_KEYS } from '@/lib/auth/scopes'
import {
  INDIA_ONLY_CARRIERS, INDIA_ONLY_FLAGS, INDIA_ONLY_SCOPES, INDIA_ONLY_SETUP_STEPS, NOT_YET_INTL_SCOPES, isIndiaStore,
  maskIndiaOnlyFlags, regionMaskedScopes,
} from '@/lib/region/country-policy'
import type { FeatureFlags } from '@/lib/catalog/site-controls'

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
    expect(new Set(INDIA_ONLY_SETUP_STEPS).size).toBe(INDIA_ONLY_SETUP_STEPS.length)
  })

  it('reads India for IN, no country, or a country it does not know', () => {
    for (const country of ['IN', ' in ', '', 'XX']) expect(isIndiaStore({ country }), country).toBe(true)
    expect(isIndiaStore({ country: undefined as unknown as string })).toBe(true)
    for (const country of ['DE', 'us', 'AE']) expect(isIndiaStore({ country }), country).toBe(false)
  })
})

describe('region masks', () => {
  const flags = {
    ...Object.fromEntries(INDIA_ONLY_FLAGS.map(k => [k, true])), manualPaymentsEnabled: true, pushEnabled: true, smsProvider: 'aws',
  } as unknown as FeatureFlags

  it('hands an Indian store, or one with no country, its switches and scopes untouched', () => {
    for (const country of ['IN', '']) {
      expect(maskIndiaOnlyFlags(flags, { country })).toBe(flags)
      expect(regionMaskedScopes({ country }).size).toBe(0)
    }
  })

  it('turns every India-only switch off elsewhere, leaving the rest and the input as they were', () => {
    const masked = maskIndiaOnlyFlags(flags, { country: 'DE' })
    for (const k of INDIA_ONLY_FLAGS) expect(masked[k as keyof FeatureFlags], k).toBe(false)
    expect([masked.manualPaymentsEnabled, masked.pushEnabled, masked.smsProvider]).toEqual([true, true, 'aws'])
    expect(flags.razorpayEnabled).toBe(true)
  })

  it('masks both scope lists elsewhere', () => {
    expect([...regionMaskedScopes({ country: 'DE' })].sort()).toEqual([...INDIA_ONLY_SCOPES, ...NOT_YET_INTL_SCOPES].sort())
  })
})
