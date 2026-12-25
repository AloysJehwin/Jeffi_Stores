import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, renderHook } from '@testing-library/react'

import StripePayRow, { openStripeCheckout, useStripeAvailable } from '@/components/shared/StripePayRow'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('StripePayRow', () => {
  it('is a radio row that selects the card', () => {
    const onSelect = vi.fn()
    render(<StripePayRow checked={false} onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('radio'))
    expect(onSelect).toHaveBeenCalled()
    expect(screen.getByTestId('stripe-pay-row')).toBeTruthy()
  })

  it('never asks the status route for an Indian store', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useStripeAvailable(false))
    expect(result.current).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('turns on abroad when the store has Stripe connected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ available: true }) })))
    const { result } = renderHook(() => useStripeAvailable(true))
    await waitFor(() => expect(result.current).toBe(true))
  })

  it('stays off when the route answers 404 (switch off)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useStripeAvailable(true))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(result.current).toBe(false)
  })

  it('leaves for Stripe on success and returns the error otherwise', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }) })))
    expect(await openStripeCheckout({ draftToken: 't', ordersPath: '/account/orders', cancelPath: '/checkout/review' })).toBeNull()
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1')

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'Your cart changed', code: 'cart_changed' }) })))
    expect(await openStripeCheckout({ draftToken: 't', ordersPath: '/account/orders', cancelPath: '/cart' })).toBe('Your cart changed')
  })
})
