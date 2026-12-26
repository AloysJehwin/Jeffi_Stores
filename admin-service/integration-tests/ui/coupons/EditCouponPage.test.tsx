import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asMember } from '../_support'

const ID = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
let scopes: string[]
let drafts: { id: string; authorId: string }[]
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  redirect: (to: string) => { throw new Error(`to ${to}`) },
  usePathname: () => `/admin/coupons/${ID}/edit`,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: async () => ({ id: ID, code: 'WALK15', is_draft: true, auto_generated: false }), queryMany: async () => [], queryCount: async () => 0 }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'localhost' }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: async () => ({ adminId: 'a1', role: 'staff', scopes }) }))
vi.mock('@/lib/admin/draft-locks', () => ({ initialDraftLock: async () => null }))
vi.mock('@/lib/admin/draft-branches', () => ({ draftBehind: async () => null, draftsOf: async () => drafts, getDraftRow: async () => null }))
vi.mock('@/lib/catalog/coupon-draft', () => ({ couponDrafts: {} }))
vi.mock('@admin/app/(admin)/admin/coupons/[id]/edit/actions', () => ({ updateCoupon: vi.fn() }))
vi.mock('@admin/app/(admin)/admin/coupons/CouponForm', () => ({ default: () => null }))
vi.mock('@admin/app/(admin)/admin/coupons/[id]/edit/CouponEligibleUsersClient', () => ({ default: () => null }))
vi.mock('@/components/admin/translations/TranslationsPanel', () => ({ default: () => null }))

import EditCouponPage from '@admin/app/(admin)/admin/coupons/[id]/edit/page'

const open = (searchParams: Record<string, string> = {}) => EditCouponPage({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve(searchParams) })

describe("a coupon's edit page without a draft, as the entry of an old draft opens it", () => {
  beforeEach(() => {
    scopes = ['coupons:read', 'coupons:write']
    drafts = []
  })

  it('asks to create one', async () => {
    render(asMember(await open(), scopes))
    expect(await screen.findByRole('dialog', { name: 'Create draft to edit' })).toHaveTextContent('WALK15')
    expect(screen.getByRole('button', { name: 'Create Draft & Edit' })).toBeInTheDocument()
  })

  it("opens one's own draft at once", async () => {
    drafts = [{ id: 'd1', authorId: 'someone' }, { id: 'd2', authorId: 'a1' }]
    await expect(open({ back: '/admin/coupons?tab=list' })).rejects.toThrow(`to /admin/coupons/${ID}/edit?back=%2Fadmin%2Fcoupons%3Ftab%3Dlist&draft=d2`)
  })

  it("shows the coupon's page to who may only read", async () => {
    scopes = ['coupons:read']
    await expect(open()).rejects.toThrow(`to /admin/coupons/${ID}/view`)
  })
})
