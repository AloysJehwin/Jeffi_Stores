import { describe, it, expect, vi, beforeEach } from 'vitest'

// Publishing a later draft of an entity made as a draft ends the hold under the entity's own id too.
let held = false
const client = {
  query: vi.fn(async (sql: string) => {
    if (/FOR UPDATE/.test(sql)) return { rows: [{ id: 'd1', coupon_id: 'c1', title: 'WALK15', base: null }] }
    if (/FROM draft_locks/.test(sql)) return { rows: held ? [{ '?column?': 1 }] : [] }
    return { rows: [] }
  }),
}
vi.mock('@/lib/shared/db', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shared/db')>()),
  withTransaction: vi.fn(async (fn: (c: typeof client) => unknown) => fn(client)),
}))
vi.mock('@/lib/admin/draft-locks', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/admin/draft-locks')>()),
  assertDraftHolder: vi.fn(async () => {}),
  closeDraftLockTx: vi.fn(async (_c: unknown, _a: unknown, _t: string, id: string) => ({ lock: { resource_id: id } })),
  announceDraftClosed: vi.fn(async () => {}),
}))
vi.mock('@/lib/admin/entity-revisions', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/admin/entity-revisions')>()),
  recordRevision: vi.fn(async () => 2),
  revisionsSince: vi.fn(async () => []),
}))

import { mergeAndPublish, type DraftAdapter } from '@/lib/admin/draft-branches'
import { closeDraftLockTx, announceDraftClosed } from '@/lib/admin/draft-locks'

const coupon = {
  type: 'coupon',
  table: 'coupon_drafts',
  entityKey: 'coupon_id',
  lockLive: async () => {},
  live: async () => ({ code: 'WALK15' }),
  toContent: () => ({ code: 'WALK15' }),
  apply: async () => {},
} as unknown as DraftAdapter
const actor = { adminId: 'a1', name: 'Runner' } as any

describe('publishing a draft', () => {
  beforeEach(() => vi.clearAllMocks())

  it('ends the hold the entity got when it was made as a draft', async () => {
    held = true
    await mergeAndPublish(coupon, 'd1', actor)
    expect(vi.mocked(closeDraftLockTx).mock.calls.map(c => c[3])).toEqual(['d1', 'c1'])
    expect(vi.mocked(announceDraftClosed).mock.calls.map(c => c[2])).toEqual(['d1', 'c1'])
  })

  it('closes only its own hold when the entity holds none', async () => {
    held = false
    await mergeAndPublish(coupon, 'd1', actor)
    expect(vi.mocked(closeDraftLockTx).mock.calls.map(c => c[3])).toEqual(['d1'])
  })
})
