import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../_support'

const router = { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams('tab=list'), usePathname: () => '/admin/coupons' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <div>{trigger}</div> }))

import CouponsTable, { type CouponRow } from '@admin/app/(admin)/admin/coupons/_components/CouponsTable'

const coupon: CouponRow = {
  id: 'c1', code: 'WALK15', description: null, discount_type: 'percentage', discount_value: 15, min_purchase_amount: null, usage_limit: null, times_used: 0,
  valid_until: null, is_active: true, auto_generated: false, generated_for_campaign: null,
}

describe('CouponsTable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as any
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it('the pencil asks to create a draft and opens the form with it, for whoever may write coupons', async () => {
    const fetchMock = vi.fn(async (..._a: unknown[]) => ({ ok: true, status: 200, json: async () => ({ success: true, draftId: 'd1' }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(asMember(<CouponsTable coupons={[coupon]} total={1} page={1} pageSize={25} query={{}} backUrl="/admin/coupons?tab=list" />, ['coupons:write']))
    const pencil = () => screen.getByRole('button', { name: 'Edit Coupon' })
    fireEvent.click(pencil())
    expect(await screen.findByRole('dialog', { name: 'Create draft to edit' })).toHaveTextContent('WALK15')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.push).not.toHaveBeenCalled()

    fireEvent.click(pencil())
    fireEvent.click(await screen.findByRole('button', { name: 'Create Draft & Edit' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin/coupons/c1/edit?back=%2Fadmin%2Fcoupons%3Ftab%3Dlist&draft=d1'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/coupons/c1/draft', { method: 'POST' })
  })
})
