import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/coupons/add' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/AIFillForm', () => ({ default: () => null }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: () => null }))
vi.mock('@/hooks/useDraftLock', async orig => ({ ...(await orig<any>()), useDraftLock: () => ({ readOnly: false }) }))
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => ({ sessionId: null }) }))

import CouponForm from '@admin/app/(admin)/admin/coupons/CouponForm'

const action = vi.fn(async () => {})
beforeEach(() => {
  action.mockClear()
})

// A browser drops the submit of a button that is off by the time the click is handled, so the click alone must not switch it off.
describe('CouponForm', () => {
  it('stays ready after a click that sends nothing', () => {
    render(asAdmin(<CouponForm action={action} submitLabel="Save as Draft" />, ['coupons:write']))
    const save = screen.getByRole('button', { name: 'Save as Draft' }) as HTMLButtonElement
    save.form!.addEventListener('submit', e => e.preventDefault(), { capture: true, once: true })
    fireEvent.click(save)
    expect(save).toBeEnabled()
    expect(save).toHaveTextContent('Save as Draft')
  })

  it('shows that it is saving once the form is sent', async () => {
    render(asAdmin(<CouponForm action={action} submitLabel="Save as Draft" />, ['coupons:write']))
    const save = screen.getByRole('button', { name: 'Save as Draft' }) as HTMLButtonElement
    fireEvent.submit(save.form!)
    await waitFor(() => expect(save).toBeDisabled())
    expect(save).toHaveTextContent('Saving')
  })

  // A new coupon goes live active when it is published, so only a live coupon has the switch.
  it('gives a new coupon no Active switch', () => {
    render(asAdmin(<CouponForm action={action} submitLabel="Save as Draft" />, ['coupons:write']))
    expect(screen.queryAllByRole('switch').length).toBe(0)
    expect(document.querySelectorAll('input[name="is_active"]').length).toBe(0)
  })

  it('gives a live coupon its switch as it stands', () => {
    render(asAdmin(<CouponForm action={action} submitLabel="Save" published defaultValues={{ is_active: false }} />, ['coupons:write']))
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    expect(document.querySelector('input[name="is_active"]')).toHaveValue('false')
  })
})
