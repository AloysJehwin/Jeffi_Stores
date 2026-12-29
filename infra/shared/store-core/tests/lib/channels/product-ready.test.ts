// What keeps a product off a channel without a standard profile, as the list of the channel's products says it.
import { describe, it, expect, vi } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/channel-standard/types', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/channel-standard/types')>()), isStandardChannel: () => false }))

import { heldBack } from '@/lib/channels/product-ready'

describe('heldBack, for a channel without a standard profile', () => {
  it('names a brand that is not approved there, and holds nothing else back', async () => {
    db.queryMany.mockImplementation(async (sql: string) =>
      sql.includes('channel_brand_approvals')
        ? [{ brand_id: 'known', status: 'approved' }]
        : [{ id: 'approved', brand_id: 'known' }, { id: 'waiting', brand_id: 'new' }, { id: 'unbranded', brand_id: null }]
    )
    const held = await heldBack('flipkart', ['approved', 'waiting', 'unbranded'])
    expect([...held].map(([id, why]) => [id, why('option')])).toEqual([
      ['approved', null],
      ['waiting', "This brand isn't approved for Flipkart. Approve it on the Brand approvals tab first."],
      ['unbranded', null],
    ])
  })
})
