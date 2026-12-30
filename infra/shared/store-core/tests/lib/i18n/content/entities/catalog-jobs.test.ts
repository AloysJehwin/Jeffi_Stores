import { describe, it, expect, vi, beforeEach } from 'vitest'

const harvestCatalogTerms = vi.fn()
const syncLocalizedSlugs = vi.fn()
vi.mock('@/lib/i18n/content/entities/catalog-terms', () => ({ harvestCatalogTerms: () => harvestCatalogTerms() }))
vi.mock('@/lib/i18n/content/entities/catalog-slugs', () => ({ syncLocalizedSlugs: () => syncLocalizedSlugs() }))

import { afterDrain, beforeSweep } from '@/lib/i18n/content/entities/catalog-jobs'

beforeEach(() => {
  harvestCatalogTerms.mockReset()
  syncLocalizedSlugs.mockReset()
})

describe('catalog job steps', () => {
  it('harvest terms before the sweep and sync slugs after the drain', async () => {
    harvestCatalogTerms.mockResolvedValue(3)
    syncLocalizedSlugs.mockResolvedValue(2)
    expect(await beforeSweep()).toBe(3)
    expect(await afterDrain()).toBe(2)
  })

  it('never fail the translation run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    harvestCatalogTerms.mockRejectedValue(new Error('db down'))
    syncLocalizedSlugs.mockRejectedValue(new Error('db down'))
    expect(await beforeSweep()).toBe(0)
    expect(await afterDrain()).toBe(0)
  })
})
