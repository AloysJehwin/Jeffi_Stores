import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

const m = vi.hoisted(() => ({ path: '/' }))
vi.mock('next/navigation', async importOriginal => ({ ...(await importOriginal<object>()), usePathname: () => m.path }))

import EcomMain from '@controller/app/(ecom)/ecom/EcomMain'
import CouponNote from '@controller/app/(ecom)/ecom/CouponNote'

const at = (path: string, coupon: string | null = 'WALKTHEME') => {
  m.path = path
  const { container, unmount } = render(<EcomMain coupon={coupon}>page</EcomMain>)
  const seen = { text: container.textContent, link: within(container).queryByRole('link')?.getAttribute('href') ?? null }
  unmount()
  return seen
}
const LINE = 'You came with coupon WALKTHEME. Sign up to use it.'

describe('the coupon of a link, for a visitor without an account', () => {
  it('is named on the landing, price and sign-up pages, with the way to sign up', () => {
    expect(at('/')).toEqual({ text: `${LINE}page`, link: '/signup' })
    expect(at('/ecom/pricing')).toEqual({ text: `${LINE}page`, link: '/signup' })
    expect(at('/signup')).toEqual({ text: `${LINE}page`, link: null })
  })

  it('is named nowhere else, and not without a coupon', () => {
    for (const path of ['/partners', '/signin', '/onboard', '/dashboard/billing']) expect(at(path).text).toBe('page')
    expect(at('/', null).text).toBe('page')
  })

  it('says no more than the code: what it gives is told to a signed-in owner', () => {
    render(<CouponNote code="WALKTHEME" linked={false} />)
    expect(screen.getByText(LINE)).toBeTruthy()
  })
})
