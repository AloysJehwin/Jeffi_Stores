import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const m = vi.hoisted(() => ({ auth: {} as any, router: { push: vi.fn() }, showToast: vi.fn(), showConfirm: vi.fn(), toggle: vi.fn() }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => m.auth }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast, showConfirm: m.showConfirm }) }))
vi.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ has: () => false, toggle: m.toggle }) }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => m.router, useLocalizedHref: () => (h: string) => h }))

import { useProductLikeShare } from '@/components/visitor/useProductLikeShare'

const heart = async () => {
  const { result } = renderHook(() => useProductLikeShare({ id: 'p1', slug: 'drill', name: 'Drill', href: '/products/drill' }))
  await act(() => result.current.handleWishlist({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as any))
}

describe('the heart on a product card', () => {
  beforeEach(() => {
    m.toggle.mockResolvedValue('added')
  })

  it('saves the product for a shopper', async () => {
    m.auth = { user: { id: 'u1' }, isLoading: false }
    await heart()
    expect(m.toggle).toHaveBeenCalledWith('p1')
    expect(m.showToast).toHaveBeenCalledWith('Added to wishlist!', 'success')
  })

  it('asks a signed-out visitor to sign in, and comes back to the product', async () => {
    m.auth = { user: null, isLoading: false, unsure: false }
    await heart()
    expect(m.toggle).not.toHaveBeenCalled()
    m.showConfirm.mock.calls[0][0].onConfirm()
    expect(m.router.push).toHaveBeenCalledWith('/login?redirect=/products/drill')
  })

  it('does not ask while nobody can say who is signed in: the server decides', async () => {
    m.auth = { user: null, isLoading: true, unsure: true }
    await heart()
    expect(m.showConfirm).not.toHaveBeenCalled()
    expect(m.toggle).toHaveBeenCalledWith('p1')
  })
})
