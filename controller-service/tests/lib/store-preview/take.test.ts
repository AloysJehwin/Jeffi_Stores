// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// "Make this my store": the sign-up form starts with what the preview knows; what the owner typed stays.

const h = vi.hoisted(() => ({ getDraft: vi.fn(), saveDraft: vi.fn(), noteTaken: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({ getDraft: h.getDraft, saveDraft: h.saveDraft }))
vi.mock('@controller/lib/store-preview/store', () => ({ noteTaken: h.noteTaken }))

import { takePreview } from '@controller/lib/store-preview/take'
import type { StorePreview } from '@controller/lib/store-preview/model'

const preview = (o: Partial<StorePreview> = {}) => ({ token: 'AAAAAAAAAAAAAAAAAAAAAA', name: 'Made-up Books', trade: 'books', city: 'Madhuranagar', country: 'IN', ...o }) as StorePreview

describe('takePreview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.getDraft.mockResolvedValue(null)
  })

  it('fills an empty sign-up with the name, the goods, the country and the city', async () => {
    await takePreview(preview(), 'owner-1')
    expect(h.saveDraft).toHaveBeenCalledWith('owner-1', 0, {
      displayName: 'Made-up Books',
      productCats: ['Books & Stationery'],
      region: { country: 'IN' },
      contact: { city: 'Madhuranagar' },
    })
    expect(h.noteTaken).toHaveBeenCalledWith('AAAAAAAAAAAAAAAAAAAAAA', 'owner-1')
  })

  it('knows the money and the clock of a shop abroad', async () => {
    await takePreview(preview({ country: 'DE', city: null }), 'owner-1')
    expect(h.saveDraft.mock.calls[0][2]).toEqual(expect.objectContaining({ region: { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin' } }))
    expect(h.saveDraft.mock.calls[0][2]).not.toHaveProperty('contact')
  })

  it('leaves what the owner typed, on the step they are at', async () => {
    h.getDraft.mockResolvedValue({ status: 'draft', current_step: 3, data: { displayName: 'My Own Name', productCats: [], contact: { email: 'o@example.com', city: '' }, plan: 'growth' } })
    await takePreview(preview(), 'owner-1')
    expect(h.saveDraft).toHaveBeenCalledWith('owner-1', 3, {
      displayName: 'My Own Name',
      productCats: ['Books & Stationery'],
      contact: { email: 'o@example.com', city: 'Madhuranagar' },
      plan: 'growth',
      region: { country: 'IN' },
    })
  })

  it('does not touch the form of a store that exists already', async () => {
    h.getDraft.mockResolvedValue({ status: 'submitted', current_step: 9, data: { displayName: 'First Store' } })
    await takePreview(preview(), 'owner-1')
    expect(h.saveDraft).not.toHaveBeenCalled()
    expect(h.noteTaken).toHaveBeenCalled()
  })
})
