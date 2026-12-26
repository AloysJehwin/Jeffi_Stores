import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { asAdmin } from '../_support'

const ID = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
let region: any = INDIA_REGION
let coupon: any
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  usePathname: () => `/admin/coupons/${ID}/view`,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/lib/shared/db', () => ({ queryOne: async () => coupon, queryMany: async () => [] }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'admin.shop.test' }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: async () => null }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => region }))
vi.mock('@/lib/i18n/store-formatters', async orig => {
  const { regionFormatters } = await orig<typeof import('@/lib/i18n/store-formatters')>()
  return { getStoreFormatters: async () => regionFormatters('en', region) }
})
vi.mock('@/lib/admin/draft-branches', () => ({ draftsForView: async () => [] }))
vi.mock('@/lib/catalog/coupon-draft', () => ({ couponDrafts: {} }))
vi.mock('@admin/app/(admin)/admin/coupons/[id]/view/actions', () => ({ startCouponDraft: vi.fn() }))
vi.mock('@/components/admin/drafts/EntityDrafts', () => ({ default: () => null }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: () => null }))
vi.mock('@/components/admin/share/ShareMenu', () => ({ default: () => null }))
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: any) => <div>{children}</div> }))

import CouponViewPage from '@admin/app/(admin)/admin/coupons/[id]/view/page'

const show = async () => {
  const page = await CouponViewPage({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) })
  return render(asAdmin(page))
}
const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent

describe("a coupon's page", () => {
  beforeEach(() => {
    region = INDIA_REGION
    coupon = {
      id: ID, code: 'NEWYEAR', description: null, discount_type: 'percentage', discount_value: 10, times_used: 0, is_active: true, auto_generated: false,
      valid_from: '2026-12-31T23:45:00Z', valid_until: '2099-01-31T18:29:00Z', created_at: '2026-12-26T04:30:00Z',
    }
  })

  it('writes when the coupon starts and ends as the rest of the admin writes a time', async () => {
    await show()
    expect(valueOf('Valid From')).toBe('1 Jan 2027, 5:15 am')
    expect(valueOf('Valid Until')).toBe('31 Jan 2099, 11:59 pm')
  })

  it("goes by the store's own clock", async () => {
    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    await show()
    expect(valueOf('Valid From')).toBe('1 Jan 2027, 00:45')
  })
})
