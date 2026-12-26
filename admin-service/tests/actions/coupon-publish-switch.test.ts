import { describe, it, expect, vi, beforeEach } from 'vitest'

// Publishing an edit of a live coupon keeps its Active switch as it stands: a paused coupon stays paused.
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;${url}` })
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: vi.fn(async () => 'localhost') }))
vi.mock('@/lib/shared/admin-path', () => ({ ap: (p: string) => p }))
vi.mock('@/lib/shared/db', async importOriginal => ({
  ...(await importOriginal<object>()),
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  queryOne: vi.fn(async () => null),
  queryMany: vi.fn(async () => []),
}))
vi.mock('@/lib/auth/action-scope', async importOriginal => ({ ...(await importOriginal<object>()), requireActionScope: vi.fn(async () => ({})) }))
vi.mock('@/lib/auth/admin-auth', async importOriginal => ({ ...(await importOriginal<object>()), getAdminSession: vi.fn(async () => null) }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: vi.fn() }))
vi.mock('@/lib/catalog/coupon-draft', async importOriginal => ({ ...(await importOriginal<object>()), publishCouponDraft: vi.fn(async () => {}) }))
vi.mock('@/lib/admin/draft-branches', async importOriginal => ({
  ...(await importOriginal<object>()),
  getDraftRow: vi.fn(),
  saveDraftContent: vi.fn(async () => {}),
}))
vi.mock('@/lib/admin/draft-locks', async importOriginal => ({
  ...(await importOriginal<object>()),
  guardDraftAction: vi.fn(async () => ({ id: 'admin-1', name: 'Admin' })),
  closeAfter: vi.fn(async () => {}),
}))

import { updateCoupon } from '@admin/app/(admin)/admin/coupons/[id]/edit/actions'
import { getDraftRow, saveDraftContent } from '@/lib/admin/draft-branches'
import { publishCouponDraft } from '@/lib/catalog/coupon-draft'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const ID = '33333333-3333-4333-8333-333333333333'
const DRAFT = '44444444-4444-4444-8444-444444444444'

function form(fields: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}
const publish = (isActive: string) =>
  updateCoupon(ID, DRAFT, form({ code: 'walk10', discount_type: 'percentage', discount_value: '10', is_active: isActive, intent: 'publish' }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION as any)
  vi.mocked(getDraftRow).mockResolvedValue({ id: DRAFT, coupon_id: ID } as any)
})

describe('publishing a coupon edit', () => {
  it('keeps a paused coupon paused', async () => {
    await expect(publish('false')).rejects.toThrow('NEXT_REDIRECT')
    expect(vi.mocked(saveDraftContent).mock.calls[0][3]).toMatchObject({ code: 'WALK10', is_active: false })
    expect(publishCouponDraft).toHaveBeenCalledWith(DRAFT, expect.anything())
  })

  it('and an active one active', async () => {
    await expect(publish('true')).rejects.toThrow('NEXT_REDIRECT')
    expect(vi.mocked(saveDraftContent).mock.calls[0][3]).toMatchObject({ is_active: true })
  })
})
