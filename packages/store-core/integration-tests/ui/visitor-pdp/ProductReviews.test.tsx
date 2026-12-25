import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const m = vi.hoisted(() => ({ auth: {} as any, router: { push: vi.fn() } }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => m.auth }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { aiStorefrontEnabled: false } }) }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => m.router }))

import ProductReviews from '@/components/visitor/ProductReviews'

const write = () => {
  render(<ProductReviews productId="p1" productName="Claw Hammer" />)
  fireEvent.click(screen.getByRole('button', { name: /Write a Review/ }))
}

describe('writing a review', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
  })

  it('sends a signed-out visitor to sign in', () => {
    m.auth = { user: null, isLoading: false, unsure: false }
    write()
    expect(m.router.push).toHaveBeenCalledWith('/login?redirect=/products/claw-hammer')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the form while nobody can say who is signed in', () => {
    m.auth = { user: null, isLoading: true, unsure: true }
    write()
    expect(screen.getByRole('dialog', { name: 'Write a Review' })).toBeInTheDocument()
    expect(m.router.push).not.toHaveBeenCalled()
  })
})
