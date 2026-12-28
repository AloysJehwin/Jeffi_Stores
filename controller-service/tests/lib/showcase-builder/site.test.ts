// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A new Showcase draft joins the owner's workspace of the same business only; another business's draft has none
// until it is published and gets its own.

const m = vi.hoisted(() => ({ createShowcaseDraft: vi.fn(), businessWorkspace: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ createShowcaseDraft: m.createShowcaseDraft, getOwnedShowcase: vi.fn(), updateShowcase: vi.fn() }))
vi.mock('@/lib/showcase/builder-data', () => ({ setShowcaseSlug: vi.fn() }))
vi.mock('@/lib/showcase/workspace', () => ({ businessWorkspace: m.businessWorkspace }))

import { saveShowcaseDetails } from '@controller/lib/showcase-builder/site'

beforeEach(() => {
  vi.clearAllMocks()
  m.createShowcaseDraft.mockImplementation(async (d: object) => ({ ok: true, site: d }))
})

describe('saveShowcaseDetails, a new draft', () => {
  it('joins the owner’s workspace of the same business', async () => {
    m.businessWorkspace.mockResolvedValue('store-1')
    await saveShowcaseDetails('owner-1', null, { slug: 'lens', business: { name: 'Lens & Light' } })
    expect(m.businessWorkspace).toHaveBeenCalledWith('owner-1', 'Lens & Light')
    expect(m.createShowcaseDraft.mock.calls[0][0]).toMatchObject({ ownerId: 'owner-1', tenantId: 'store-1' })
  })

  it('has no workspace for another business, nor when the lookup fails', async () => {
    m.businessWorkspace.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('db down'))
    await saveShowcaseDetails('owner-1', null, { slug: 'sweet', business: { name: 'Sweet Spot' } })
    await saveShowcaseDetails('owner-1', null, { slug: 'sweet', business: { name: 'Sweet Spot' } })
    expect(m.createShowcaseDraft.mock.calls.map(c => c[0].tenantId)).toEqual([null, null])
  })
})
