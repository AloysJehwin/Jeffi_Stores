import { describe, expect, it, vi } from 'vitest'

// The app's API client loads React Native; the rule needs none of it.
const api = vi.hoisted(() => vi.fn())
vi.mock('../../client/src/api/client', () => ({ api }))
vi.mock('../../client/src/stores/regionStore', () => ({ useRegionStore: { getState: () => ({ set: vi.fn() }) } }))

import { getStoreConfig } from '../../client/src/api/storeConfig'

const config = (isIndia: boolean) => ({ slug: 's', flags: { digitalProductsEnabled: true, codEnabled: false }, region: { country: isIndia ? 'IN' : 'DE', isIndia } })

describe("the app's store config", () => {
  it('sells digital products in India as the store says', async () => {
    api.mockResolvedValueOnce(config(true))
    expect((await getStoreConfig()).flags.digitalProductsEnabled).toBe(true)
  })

  it('sells none abroad, where the app takes no online payment', async () => {
    api.mockResolvedValueOnce(config(false))
    expect((await getStoreConfig()).flags).toEqual({ digitalProductsEnabled: false, codEnabled: false })
  })
})
